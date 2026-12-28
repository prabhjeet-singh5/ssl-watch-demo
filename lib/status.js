export const DAY_MS = 86_400_000;

export const STATUS_LABELS = { valid: "Working", soon: "Expiring soon", broken: "Broken", pending: "Checking" };
const PRIORITY = { broken: 0, soon: 1, pending: 2, valid: 3 };

// Every way a certificate can fail: what happened, and what to do about it.
export const PROBLEMS = {
  expired: { fix: "Renew the certificate and install the new one on the server." },
  "not-yet-valid": { note: "Not valid yet", fix: "Check the server clock and the certificate's start date." },
  "wrong-host": { note: "Belongs to a different domain", fix: "Issue a certificate that lists this exact domain name." },
  "self-signed": { note: "Signed by itself, not by an authority", fix: "Replace it with one from a public certificate authority." },
  untrusted: { note: "Issued by an authority browsers don't trust", fix: "Use a certificate authority that browsers already trust." },
  "incomplete-chain": { note: "Missing the link to its authority", fix: "Install the intermediate certificate next to the site's own." },
  unreachable: { fix: "Check the spelling, the DNS records and that port 443 is open." },
};

// Node reports trust problems as codes.
const TRUST_CODES = {
  CERT_HAS_EXPIRED: "expired",
  CERT_NOT_YET_VALID: "not-yet-valid",
  ERR_TLS_CERT_ALTNAME_INVALID: "wrong-host",
  DEPTH_ZERO_SELF_SIGNED_CERT: "self-signed",
  SELF_SIGNED_CERT_IN_CHAIN: "untrusted",
  UNABLE_TO_GET_ISSUER_CERT_LOCALLY: "untrusted",
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: "incomplete-chain",
};

const CONNECTION_CODES = {
  ENOTFOUND: "This domain doesn't exist",
  EAI_AGAIN: "The domain lookup failed",
  ECONNREFUSED: "The site refused the connection",
  ECONNRESET: "The site closed the connection",
  ETIMEDOUT: "The site didn't answer in time",
  EPRIVATE: "Private addresses can't be checked",
  ENOCERT: "The site sent no certificate",
};

export const plural = (n, word) => `${n.toLocaleString("en")} ${word}${n === 1 ? "" : "s"}`;

/** Turn one raw check result into everything the page shows. */
export function toRow(domain, result, now = Date.now()) {
  const row = { domain, result: result ?? null, issued: null, expiry: null, days: null, lifeLeft: null };
  if (!result) return { ...row, status: "pending", reason: null, note: "Checking…" };
  if (!result.ok) return { ...row, status: "broken", reason: "unreachable", note: CONNECTION_CODES[result.error] ?? `The check failed (${result.error})` };

  const from = Date.parse(result.validFrom);
  const to = Date.parse(result.validTo);
  const days = Math.floor((to - now) / DAY_MS);
  Object.assign(row, {
    days,
    issued: result.validFrom.slice(0, 10),
    expiry: result.validTo.slice(0, 10),
    lifeLeft: Math.min(1, Math.max(0, (to - now) / (to - from))),
  });

  if (days < 0) return { ...row, status: "broken", reason: "expired", note: `Expired ${plural(-days, "day")} ago` };
  if (!result.trusted) {
    const reason = TRUST_CODES[result.trustError] ?? "untrusted";
    return { ...row, status: "broken", reason, note: PROBLEMS[reason].note ?? "An authority in its chain has expired" };
  }
  // Some certificates only last days, so warn in the last third of the lifetime, up to 30 days ahead.
  const warnAt = Math.min(30, (to - from) / DAY_MS / 3);
  return { ...row, status: days <= warnAt ? "soon" : "valid", reason: "ok", note: days === 0 ? "Expires today" : `${plural(days, "day")} left` };
}

/** Six yes/no checks. null means an earlier failure stopped this one from being tested. */
export function checksFor({ result, reason, days }) {
  const up = Boolean(result?.ok);
  const test = value => (up ? value : null);
  const strong = { RSA: 2048, EC: 256 };
  return [
    { label: "Site answers", pass: result ? up : null },
    { label: "In date", pass: test(days >= 0 && reason !== "not-yet-valid") },
    { label: "Name matches", pass: test(result?.nameMatches) },
    { label: "Trusted issuer", pass: test(result?.trusted || reason === "wrong-host" ? true : reason === "expired" ? null : false) },
    { label: "Modern TLS", pass: test(["TLSv1.2", "TLSv1.3"].includes(result?.protocol)) },
    { label: "Strong key", pass: test(result?.key?.bits >= strong[result?.key?.type]) },
  ];
}

/** Worst first, then soonest to expire, then by name. */
export function sortRows(rows) {
  return [...rows].sort(
    (a, b) =>
      PRIORITY[a.status] - PRIORITY[b.status] ||
      (a.days ?? Infinity) - (b.days ?? Infinity) ||
      a.domain.localeCompare(b.domain),
  );
}

export function countByStatus(rows) {
  const counts = { valid: 0, soon: 0, broken: 0, pending: 0 };
  for (const row of rows) counts[row.status] += 1;
  return counts;
}

/** Compare results with the known answer for each test site. A site that should answer but doesn't proves nothing, so it isn't counted. */
export function selfTest(sites, rows) {
  const reasons = new Map(rows.map(row => [row.domain, row.reason]));
  const isSilent = site => reasons.get(site.domain) === "unreachable" && site.expect !== "unreachable";
  const silent = sites.filter(isSilent).map(site => site.domain);
  const done = sites.filter(site => reasons.get(site.domain) && !isSilent(site));
  const mismatches = done
    .filter(site => reasons.get(site.domain) !== site.expect)
    .map(site => ({ domain: site.domain, expected: site.expect, actual: reasons.get(site.domain) }));
  return { total: done.length, passed: done.length - mismatches.length, mismatches, silent };
}

const DOMAIN = /^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
export const isDomain = value => DOMAIN.test(value);

/** Accept a pasted URL and keep only the host name. */
export const cleanDomain = input =>
  input.trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/[/?#].*$/, "").replace(/:\d+$/, "").replace(/\.$/, "");
