import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { cleanDomain, isDomain } from "./status.js";
import { store, update } from "./store.js";

const scrypt = promisify(scryptCallback);
const SESSION_DAYS = 30;
const MAX_SESSIONS = 5;
export const MAX_SITES = 100;
export const REMINDER_DAYS = [30, 14, 7, 1];

/** An error whose message is safe to show to the person using the site. */
export class UserError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const sha256 = text => createHash("sha256").update(text).digest("hex");
const same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const pathOf = id => `accounts/${id}.json`;
const idOf = email => sha256(email);

async function hashPassword(password, salt = randomBytes(16).toString("hex")) {
  const key = await scrypt(password.normalize("NFKC"), salt, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return { salt, hash: key.toString("hex") };
}

function readEmail(input) {
  const email = String(input ?? "").trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new UserError("Enter a full email address, such as you@example.com");
  return email;
}

function readNewPassword(input) {
  const password = String(input ?? "");
  if (password.length < 10) throw new UserError("Use a password with at least 10 characters");
  if (password.length > 200) throw new UserError("Use a password with 200 characters or fewer");
  return password;
}

/* Recovery codes skip letters that look like numbers. */
const ALPHABET = "ABCDEFGHJKMNPQRSTVWXYZ23456789";
const newRecoveryCode = () => {
  const letters = [];
  while (letters.length < 20) for (const byte of randomBytes(32)) if (byte < 240 && letters.length < 20) letters.push(ALPHABET[byte % ALPHABET.length]);
  return letters.join("").match(/.{5}/g).join("-");
};
const hashRecovery = code => sha256(String(code ?? "").toUpperCase().replace(/[^A-Z0-9]/g, ""));

/* Slows down guessing. It's per server, so it's a speed bump, not a wall. */
const attempts = new Map();
function allow(key, limit, minutes) {
  const now = Date.now();
  const recent = (attempts.get(key) ?? []).filter(time => now - time < minutes * 60_000);
  if (recent.length >= limit) throw new UserError(`Too many tries. Wait ${minutes} minutes, then try again.`, 429);
  attempts.set(key, [...recent, now]);
  if (attempts.size > 5000) attempts.delete(attempts.keys().next().value);
}
export const resetLimits = () => attempts.clear();

function startSession(account) {
  const token = randomBytes(32).toString("base64url");
  const now = Date.now();
  account.sessions = [
    { hash: sha256(token), expires: now + SESSION_DAYS * 86_400_000 },
    ...account.sessions.filter(session => session.expires > now),
  ].slice(0, MAX_SESSIONS);
  return { session: `${idOf(account.email)}.${token}`, maxAge: SESSION_DAYS * 86_400 };
}

/** The parts of an account its owner can see. */
const view = account => ({
  email: account.email,
  sites: account.sites,
  reminderDays: account.reminderDays,
  calendar: `/api/calendar?id=${idOf(account.email)}&key=${account.calendarKey}`,
});

export async function signUp({ email: rawEmail, password: rawPassword }, ip = "") {
  const email = readEmail(rawEmail);
  const password = readNewPassword(rawPassword);
  allow(`signup ${ip}`, 5, 60);
  const recoveryCode = newRecoveryCode();
  const account = {
    email,
    password: await hashPassword(password),
    recovery: hashRecovery(recoveryCode),
    calendarKey: randomBytes(24).toString("base64url"),
    reminderDays: REMINDER_DAYS,
    sites: [],
    sessions: [],
    createdAt: new Date().toISOString(),
  };
  const started = startSession(account);
  if (!(await store.create(pathOf(idOf(email)), account))) throw new UserError("You already have an account with this email. Sign in instead.", 409);
  return { ...started, account: view(account), recoveryCode };
}

export async function signIn({ email: rawEmail, password }, ip = "") {
  const email = readEmail(rawEmail);
  allow(`signin ${email}`, 8, 15);
  allow(`signin-ip ${ip}`, 40, 15);
  const path = pathOf(idOf(email));
  const found = await store.read(path);
  // Hash even when there's no account, so timing doesn't reveal which emails are registered.
  const given = await hashPassword(String(password ?? "").slice(0, 200), found?.value.password.salt ?? "no account");
  if (!found || !same(given.hash, found.value.password.hash)) throw new UserError("That email and password don't match. Check both and try again.", 401);
  attempts.delete(`signin ${email}`);
  let started;
  const account = await update(path, current => { started = startSession(current); return current; });
  return { ...started, account: view(account) };
}

export async function resetPassword({ email: rawEmail, recoveryCode, password: rawPassword }, ip = "") {
  const email = readEmail(rawEmail);
  const password = readNewPassword(rawPassword);
  allow(`reset ${email}`, 8, 15);
  allow(`reset-ip ${ip}`, 20, 15);
  const path = pathOf(idOf(email));
  const found = await store.read(path);
  if (!found || !same(hashRecovery(recoveryCode), found.value.recovery)) throw new UserError("That email and recovery code don't match. Check both and try again.", 401);
  const hashed = await hashPassword(password);
  const nextCode = newRecoveryCode();
  let started;
  const account = await update(path, current => {
    // A reset signs out every other device.
    Object.assign(current, { password: hashed, recovery: hashRecovery(nextCode), sessions: [] });
    started = startSession(current);
    return current;
  });
  return { ...started, account: view(account), recoveryCode: nextCode };
}

/** Turn a session cookie back into an account, or null. */
export async function fromSession(cookie) {
  const [id, token] = String(cookie ?? "").split(".");
  if (!/^[0-9a-f]{64}$/.test(id) || !token) return null;
  const found = await store.read(pathOf(id));
  const hash = sha256(token);
  if (!found?.value.sessions.some(session => session.expires > Date.now() && same(session.hash, hash))) return null;
  return { id, hash, account: view(found.value) };
}

const change = async (id, edit) => view(await update(pathOf(id), account => { edit(account); return account; }));

export const signOut = ({ id, hash }) => change(id, account => { account.sessions = account.sessions.filter(session => session.hash !== hash); });
export const deleteAccount = ({ id }) => store.remove(pathOf(id));

const readClient = input => String(input ?? "").replace(/\s+/g, " ").trim().slice(0, 60);

/** Split pasted text into good domains and pieces that aren't domains. */
export function readDomains(text) {
  const parts = String(text ?? "").slice(0, 20_000).split(/[\s,;]+/).map(cleanDomain).filter(Boolean);
  return { domains: [...new Set(parts.filter(isDomain))], rejected: [...new Set(parts.filter(part => !isDomain(part)))] };
}

export async function addSites({ id }, { text, client }) {
  const { domains, rejected } = readDomains(text);
  if (!domains.length) throw new UserError("Add at least one website, such as example.com");
  let added = 0;
  const account = await change(id, current => {
    const known = new Set(current.sites.map(site => site.domain));
    const fresh = domains.filter(domain => !known.has(domain));
    if (current.sites.length + fresh.length > MAX_SITES) throw new UserError(`An account can hold ${MAX_SITES} sites. You have ${current.sites.length} and tried to add ${fresh.length}.`);
    added = fresh.length;
    current.sites = [...fresh.map(domain => ({ domain, client: readClient(client) })), ...current.sites];
  });
  return { account, added, repeated: domains.length - added, rejected: rejected.slice(0, 5) };
}

export const removeSite = ({ id }, { domain }) => change(id, account => { account.sites = account.sites.filter(site => site.domain !== domain); });

export const renameClient = ({ id }, { domain, client }) => change(id, account => {
  account.sites = account.sites.map(site => (site.domain === domain ? { ...site, client: readClient(client) } : site));
});

export function setReminders({ id }, { days }) {
  const chosen = REMINDER_DAYS.filter(day => Array.isArray(days) && days.includes(day));
  if (!chosen.length) throw new UserError("Keep at least one reminder on");
  return change(id, account => { account.reminderDays = chosen; });
}

export const renewCalendar = ({ id }) => change(id, account => { account.calendarKey = randomBytes(24).toString("base64url"); });

/** Calendar apps can't sign in, so the link carries its own key. */
export async function fromCalendarKey(id, key) {
  if (!/^[0-9a-f]{64}$/.test(String(id)) || !key) return null;
  const found = await store.read(pathOf(id));
  return found && same(sha256(String(key)), sha256(found.value.calendarKey)) ? view(found.value) : null;
}
