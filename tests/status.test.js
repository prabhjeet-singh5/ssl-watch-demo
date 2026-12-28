import assert from "node:assert/strict";
import { test } from "node:test";
import { toCsv, toReminder } from "../lib/exports.js";
import { checksFor, cleanDomain, countByStatus, isDomain, selfTest, sortRows, toRow } from "../lib/status.js";
import { bytesFrom } from "../src/seal.js";

const NOW = Date.parse("2026-12-28T00:00:00Z");
const cert = (days, extra = {}) => ({
  ok: true, validFrom: "2015-01-01T00:00:00.000Z", validTo: new Date(NOW + days * 86_400_000).toISOString(),
  issuer: "Test CA", trusted: true, trustError: null, nameMatches: true, protocol: "TLSv1.3", key: { type: "RSA", bits: 2048 }, ms: 40, ...extra,
});
const row = (domain, days, extra) => toRow(domain, days === undefined ? undefined : cert(days, extra), NOW);

for (const [days, status] of [[31, "valid"], [30, "soon"], [0, "soon"], [-1, "broken"]]) {
  test(`${days} days left is ${status}`, () => assert.equal(row("a.com", days).status, status));
}
test("a week-long certificate only warns in its last third", () => {
  const week = days => row("a.com", days, { validFrom: new Date(NOW + (days - 6.6) * 86_400_000).toISOString() }).status;
  assert.equal(week(4), "valid");
  assert.equal(week(2), "soon");
});
test("wording for time left", () => {
  assert.equal(row("a.com", 1).note, "1 day left");
  assert.equal(row("a.com", 0).note, "Expires today");
  assert.equal(row("a.com", -1).note, "Expired 1 day ago");
});
test("no result yet is pending", () => assert.equal(row("a.com").status, "pending"));
test("expired wins over any trust error", () => assert.equal(row("a.com", -400, { trusted: false, trustError: "CERT_HAS_EXPIRED" }).reason, "expired"));

for (const [code, reason] of [
  ["ERR_TLS_CERT_ALTNAME_INVALID", "wrong-host"], ["DEPTH_ZERO_SELF_SIGNED_CERT", "self-signed"], ["SELF_SIGNED_CERT_IN_CHAIN", "untrusted"],
  ["UNABLE_TO_VERIFY_LEAF_SIGNATURE", "incomplete-chain"], ["SOMETHING_NEW", "untrusted"],
]) {
  test(`${code} is broken (${reason}) even with 90 days left`, () => {
    const result = row("a.com", 90, { trusted: false, trustError: code });
    assert.equal(result.status, "broken");
    assert.equal(result.reason, reason);
    assert.ok(result.note);
  });
}
test("an expired link further up the chain still gets a message", () => assert.equal(row("a.com", 90, { trusted: false, trustError: "CERT_HAS_EXPIRED" }).note, "An authority in its chain has expired"));
test("a failed connection is explained in plain words", () => assert.equal(toRow("a.com", { ok: false, error: "ENOTFOUND" }, NOW).note, "This domain doesn't exist"));

const verdicts = value => Object.fromEntries(checksFor(value).map(({ label, pass }) => [label, pass]));
test("a good certificate passes all six checks", () => assert.ok(Object.values(verdicts(row("a.com", 90))).every(pass => pass === true)));
test("a wrong name fails only the name check", () => {
  const result = verdicts(row("a.com", 90, { trusted: false, trustError: "ERR_TLS_CERT_ALTNAME_INVALID", nameMatches: false }));
  assert.equal(result["Name matches"], false);
  assert.equal(result["Trusted issuer"], true);
});
test("trust is marked not tested once a certificate has expired", () => assert.equal(verdicts(row("a.com", -5, { trusted: false, trustError: "CERT_HAS_EXPIRED" }))["Trusted issuer"], null));
test("old TLS and weak keys fail", () => {
  const result = verdicts(row("a.com", 90, { protocol: "TLSv1.1", key: { type: "RSA", bits: 1024 } }));
  assert.equal(result["Modern TLS"], false);
  assert.equal(result["Strong key"], false);
});
test("a 256-bit elliptic curve key is strong", () => assert.equal(verdicts(row("a.com", 90, { key: { type: "EC", bits: 256 } }))["Strong key"], true));
test("an unreachable site fails one check and skips the rest", () => assert.deepEqual(Object.values(verdicts(toRow("a.com", { ok: false, error: "ENOTFOUND" }, NOW))), [false, null, null, null, null, null]));

test("rows sort by urgency, then soonest expiry, then name", () => {
  const rows = [row("z.com", 90), row("b.com", 5), row("a.com", 90), row("c.com", -3)];
  assert.deepEqual(sortRows(rows).map(item => item.domain), ["c.com", "b.com", "a.com", "z.com"]);
  assert.deepEqual(countByStatus(rows), { valid: 2, soon: 1, broken: 1, pending: 0 });
});
test("self-test reports a wrong answer", () => {
  const result = selfTest([{ domain: "a.com", expect: "ok" }, { domain: "b.com", expect: "expired" }], [row("a.com", 90), row("b.com", 90)]);
  assert.equal(result.passed, 1);
  assert.deepEqual(result.mismatches, [{ domain: "b.com", expected: "expired", actual: "ok" }]);
});
test("the self-test leaves out test sites that don't answer", () => {
  const down = domain => toRow(domain, { ok: false, error: "ECONNRESET" }, NOW);
  const result = selfTest([{ domain: "a.com", expect: "ok" }, { domain: "b.com", expect: "expired" }, { domain: "c.invalid", expect: "unreachable" }], [row("a.com", 90), down("b.com"), down("c.invalid")]);
  assert.deepEqual(result, { total: 2, passed: 2, mismatches: [], silent: ["b.com"] });
});
test("a pasted URL is reduced to its domain", () => assert.equal(cleanDomain("  HTTPS://Example.com:8443/path?q=1#x "), "example.com"));
test("domain validation", () => {
  for (const good of ["example.com", "a-b.example.co.uk", "unreachable.invalid"]) assert.ok(isDomain(good), good);
  for (const bad of ["", "localhost", "127.0.0.1", "-a.com", "a..com", "exa mple.com", "javascript:alert(1)"]) assert.ok(!isDomain(bad), bad);
});

test("the report quotes cells and disarms formulas", () => {
  const csv = toCsv([row("a.com", 90, { issuer: '=HYPERLINK("x")' })]);
  assert.match(csv, /"'=HYPERLINK\(""x""\)"/);
  assert.equal(csv.split("\r\n").length, 2);
});
test("the reminder lands two weeks before expiry, or today if that has passed", () => {
  assert.match(toReminder({ domain: "a.com", expiry: "2027-03-28" }, NOW), /DTSTART;VALUE=DATE:20270314/);
  assert.match(toReminder({ domain: "a.com", expiry: "2027-01-02" }, NOW), /DTSTART;VALUE=DATE:20261228/);
});
test("a seal uses the fingerprint and stays the same each time", () => {
  assert.deepEqual([...bytesFrom("AB:".repeat(31) + "0F")].slice(-2), [171, 15]);
  assert.deepEqual(bytesFrom("example"), bytesFrom("example"));
  assert.notDeepEqual(bytesFrom("example"), bytesFrom("example2"));
});
