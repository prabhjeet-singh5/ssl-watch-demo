import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import accountApi from "../api/account.js";
import calendarApi from "../api/calendar.js";
import { readDomains, resetLimits } from "../lib/accounts.js";
import { remindersFor, toCalendar } from "../lib/calendar.js";
import { toCsv } from "../lib/exports.js";
import { toRow } from "../lib/status.js";
import { store } from "../lib/store.js";

const HOST = "ssl-watch.test";
let count = 0;
const newEmail = () => `person${(count += 1)}@example.com`;
const PASSWORD = "correct horse battery";

/** Calls the real API function the way a browser would, keeping its cookie. */
function browser() {
  let cookie = "";
  const run = async (handler, req) => {
    const res = {
      headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; }, send(b) { this.body = b; return this; },
    };
    await handler({ headers: {}, query: {}, cookies: cookie ? { "__Host-sslwatch": cookie } : {}, ...req }, res);
    if (res.headers["Set-Cookie"]) cookie = /^__Host-sslwatch=([^;]*)/.exec(res.headers["Set-Cookie"])[1];
    return res;
  };
  return {
    get cookie() { return cookie; },
    set cookie(value) { cookie = value; },
    get: () => run(accountApi, { method: "GET" }),
    post: (action, body = {}, headers = {}) => run(accountApi, { method: "POST", headers: { host: HOST, origin: `https://${HOST}`, "content-type": "application/json", ...headers }, body: { action, ...body } }),
    calendar: path => run(calendarApi, { method: "GET", query: Object.fromEntries(new URL(path, "https://x").searchParams) }),
  };
}
async function member() {
  const me = browser();
  const email = newEmail();
  const { body } = await me.post("signup", { email, password: PASSWORD });
  return { me, email, recoveryCode: body.recoveryCode, account: body.account };
}
beforeEach(resetLimits);

test("nobody sees a list without signing in", async () => {
  assert.equal((await browser().get()).code, 401);
  for (const action of ["add", "remove", "rename", "reminders", "new-link"]) assert.equal((await browser().post(action, { text: "example.com" })).code, 401, action);
});

test("sign up, add sites, sign out, sign back in and the list is still there", async () => {
  const { me, email } = await member();
  const added = await me.post("add", { text: "https://Example.com/a, example.org\nexample.org  not_a_site", client: "  Asha   Studio " });
  assert.equal(added.body.added, 2);
  assert.deepEqual(added.body.rejected, ["not_a_site"]);
  assert.deepEqual(added.body.account.sites, [{ domain: "example.com", client: "Asha Studio" }, { domain: "example.org", client: "Asha Studio" }]);
  await me.post("signout");
  assert.equal((await me.get()).code, 401);
  assert.equal((await me.post("signin", { email: email.toUpperCase(), password: PASSWORD })).code, 200);
  assert.equal((await me.get()).body.account.sites.length, 2);
});

test("signing out ends the session itself, so a copied cookie stops working", async () => {
  const { me } = await member();
  const copied = me.cookie;
  await me.post("signout");
  const thief = browser();
  thief.cookie = copied;
  assert.equal((await thief.get()).code, 401);
});

test("the cookie can't be read by scripts or sent over plain HTTP", async () => {
  const res = await browser().post("signup", { email: newEmail(), password: PASSWORD });
  for (const part of ["HttpOnly", "Secure", "SameSite=Lax", "Path=/"]) assert.ok(res.headers["Set-Cookie"].includes(part), part);
});

test("a wrong password and an unknown email get the same answer", async () => {
  const { email } = await member();
  const wrong = await browser().post("signin", { email, password: "not the password" });
  const unknown = await browser().post("signin", { email: newEmail(), password: PASSWORD });
  assert.equal(wrong.code, 401);
  assert.deepEqual(wrong.body, unknown.body);
});

test("guessing gets slowed down", async () => {
  const { email } = await member();
  const codes = [];
  for (let i = 0; i < 9; i += 1) codes.push((await browser().post("signin", { email, password: `guess ${i}` })).code);
  assert.deepEqual(codes.slice(-2), [401, 429]);
});

test("one email can't be registered twice, and the first account is untouched", async () => {
  const { me, email } = await member();
  await me.post("add", { text: "example.com" });
  assert.equal((await browser().post("signup", { email, password: "another password" })).code, 409);
  assert.equal((await me.get()).body.account.sites.length, 1);
});

test("weak passwords and broken emails are refused", async () => {
  assert.equal((await browser().post("signup", { email: newEmail(), password: "short" })).code, 400);
  for (const email of ["", "nope", "a@b", "a b@c.com", null, { x: 1 }]) assert.equal((await browser().post("signup", { email, password: PASSWORD })).code, 400);
});

test("two accounts never see or change each other's sites", async () => {
  const a = await member();
  const b = await member();
  await a.me.post("add", { text: "example.com" });
  await b.me.post("remove", { domain: "example.com" });
  assert.equal((await b.me.get()).body.account.sites.length, 0);
  assert.equal((await a.me.get()).body.account.sites.length, 1);
  b.me.cookie = `${a.me.cookie.split(".")[0]}.${b.me.cookie.split(".")[1]}`;
  assert.equal((await b.me.get()).code, 401);
});

test("the recovery code resets the password once and signs out other devices", async () => {
  const { me, email, recoveryCode } = await member();
  assert.match(recoveryCode, /^([A-HJ-NP-Z2-9]{5}-){3}[A-HJ-NP-Z2-9]{5}$/);
  const fresh = browser();
  assert.equal((await fresh.post("reset", { email, recoveryCode: "AAAAA-AAAAA-AAAAA-AAAAA", password: "a brand new one" })).code, 401);
  assert.equal((await fresh.post("reset", { email, recoveryCode: recoveryCode.toLowerCase().replaceAll("-", " "), password: "a brand new one" })).code, 200);
  assert.equal((await me.get()).code, 401);
  assert.equal((await browser().post("reset", { email, recoveryCode, password: "reuse the old code" })).code, 401);
  assert.equal((await browser().post("signin", { email, password: PASSWORD })).code, 401);
  assert.equal((await browser().post("signin", { email, password: "a brand new one" })).code, 200);
});

test("requests from other websites are refused", async () => {
  const { me } = await member();
  assert.equal((await me.post("add", { text: "example.com" }, { origin: "https://evil.example" })).code, 403);
  assert.equal((await me.post("add", { text: "example.com" }, { origin: undefined })).code, 403);
  assert.equal((await me.post("add", { text: "example.com" }, { "content-type": "text/plain" })).code, 403);
});

test("secrets never leave the server, and passwords aren't stored as typed", async () => {
  const { me, email } = await member();
  const seen = JSON.stringify((await me.get()).body);
  for (const word of ["hash", "salt", "sessions", "recovery"]) assert.ok(!seen.includes(word), word);
  const { createHash } = await import("node:crypto");
  const saved = JSON.stringify((await store.read(`accounts/${createHash("sha256").update(email).digest("hex")}.json`)).value);
  assert.ok(!saved.includes(PASSWORD) && !saved.includes(me.cookie.split(".")[1]));
});

test("an account holds 100 sites and says so past that", async () => {
  const { me } = await member();
  const list = n => Array.from({ length: n }, (_, i) => `site${i}.example.com`).join(" ");
  assert.equal((await me.post("add", { text: list(100) })).body.added, 100);
  const over = await me.post("add", { text: "one-more.example.com" });
  assert.equal(over.code, 400);
  assert.match(over.body.error, /100 sites/);
});

test("two saves at the same moment both count", async () => {
  const { me } = await member();
  await Promise.all(["a.example.com", "b.example.com", "c.example.com"].map(text => me.post("add", { text })));
  assert.equal((await me.get()).body.account.sites.length, 3);
});

test("client names and reminder days can be edited", async () => {
  const { me } = await member();
  await me.post("add", { text: "example.com" });
  assert.equal((await me.post("rename", { domain: "example.com", client: "Ravi" })).body.account.sites[0].client, "Ravi");
  assert.deepEqual((await me.post("reminders", { days: [7, 1, 99] })).body.account.reminderDays, [7, 1]);
  assert.equal((await me.post("reminders", { days: [] })).code, 400);
});

test("the calendar link works without signing in, and a new link kills the old one", async () => {
  const { me, account } = await member();
  assert.match((await browser().calendar(account.calendar)).body, /^BEGIN:VCALENDAR/);
  const next = (await me.post("new-link")).body.account.calendar;
  assert.notEqual(next, account.calendar);
  assert.equal((await browser().calendar(account.calendar)).code, 404);
  assert.equal((await browser().calendar(next)).code, 200);
  assert.equal((await browser().calendar(next.replace(/key=.*/, "key="))).code, 404);
});

test("deleting an account removes the list, and the email can start again", async () => {
  const { me, email } = await member();
  await me.post("add", { text: "example.com" });
  await me.post("delete");
  assert.equal((await me.get()).code, 401);
  const again = browser();
  assert.equal((await again.post("signup", { email, password: PASSWORD })).code, 200);
  assert.equal((await again.get()).body.account.sites.length, 0);
});

test("pasted lists are split and cleaned", () => {
  assert.deepEqual(readDomains("https://a.com/x;b.com,\n\n A.com  c.co.uk:443 what?"), { domains: ["a.com", "b.com", "c.co.uk"], rejected: ["what"] });
});

/* Calendar contents */
const NOW = Date.parse("2026-12-28T10:00:00Z");
const site = (domain, days, life = 90, extra = {}) => ({
  ...toRow(domain, { ok: true, trusted: true, trustError: null, validFrom: new Date(NOW + (days - life) * 86_400_000).toISOString(), validTo: new Date(NOW + days * 86_400_000).toISOString(), ...extra }, NOW), client: "",
});
const plan = (rows, days = [30, 14, 7, 1]) => remindersFor(rows, days, NOW).map(item => [new Date(item.date).toISOString().slice(0, 10), item.title]);

test("a certificate with 60 days left gets four reminders and a last-day warning", () => {
  assert.deepEqual(plan([site("a.com", 60)]), [
    ["2027-01-27", "Renew a.com: 30 days left"], ["2027-02-12", "Renew a.com: 14 days left"], ["2027-02-19", "Renew a.com: 7 days left"], ["2027-02-25", "Renew a.com: 1 day left"], ["2027-02-26", "a.com expires today"],
  ]);
});
test("reminders that already passed are left out", () => assert.deepEqual(plan([site("a.com", 10)]).map(item => item[1]), ["Renew a.com: 7 days left", "Renew a.com: 1 day left", "a.com expires today"]));
test("a week-long certificate doesn't get a 7-day reminder", () => assert.deepEqual(plan([site("a.com", 5, 7)]).map(item => item[1]), ["Renew a.com: 1 day left", "a.com expires today"]));
test("a broken site stays on today's date", () => {
  assert.deepEqual(plan([{ ...site("a.com", -3), client: "Ravi" }]), [["2026-12-28", "Fix a.com (Ravi): expired 3 days ago"]]);
  assert.deepEqual(plan([{ ...toRow("b.invalid", { ok: false, error: "ENOTFOUND" }, NOW), client: "" }]), [["2026-12-28", "Check b.invalid: this domain doesn't exist"]]);
});
test("the calendar file escapes text and keeps lines short", () => {
  const text = toCalendar(remindersFor([{ ...site("a.com", 60), client: "Ravi, Sons; Co\\ राजेश और साथी प्राइवेट लिमिटेड" }], [30], NOW), NOW);
  assert.ok(text.includes("Ravi\\, Sons\\; Co\\\\"));
  for (const line of text.split("\r\n")) assert.ok(Buffer.byteLength(line) <= 75, line);
  assert.equal(text.match(/BEGIN:VEVENT/g).length, 2);
  assert.ok(text.replaceAll("\r\n ", "").includes("राजेश और साथी"));
});
test("the report includes clients only when there are some", () => {
  assert.match(toCsv([{ ...site("a.com", 60), client: "Ravi" }]), /^"Domain","Client"/);
  assert.match(toCsv([site("a.com", 60)]), /^"Domain","Status"/);
});
