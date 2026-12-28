import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import tls from "node:tls";
import handler from "../api/check.js";
import { checkDomain, isPrivate } from "../lib/checkDomain.js";
import { toRow } from "../lib/status.js";

let dir, server, silent;
const local = (_name, options, done) => (options.all ? done(null, [{ address: "127.0.0.1", family: 4 }]) : done(null, "127.0.0.1", 4));
const listen = instance => new Promise(resolve => instance.listen(0, "127.0.0.1", resolve));

before(async () => {
  dir = mkdtempSync(join(tmpdir(), "sslwatch-"));
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "90", "-subj", "/O=Local Test/CN=demo.test", "-addext", "subjectAltName=DNS:demo.test", "-keyout", join(dir, "key.pem"), "-out", join(dir, "cert.pem")], { stdio: "ignore" });
  server = tls.createServer({ key: readFileSync(join(dir, "key.pem")), cert: readFileSync(join(dir, "cert.pem")) }, socket => socket.end());
  server.on("tlsClientError", () => {});
  silent = net.createServer(socket => socket.on("error", () => {}));
  await Promise.all([listen(server), listen(silent)]);
});

after(() => { server.close(); silent.close(); rmSync(dir, { recursive: true, force: true }); });

test("reads a real certificate over TLS and spots that it is self-signed", async () => {
  const result = await checkDomain("demo.test", { port: server.address().port, lookup: local });
  assert.equal(result.ok, true);
  assert.equal(result.issuer, "Local Test");
  assert.equal(result.nameMatches, true);
  assert.deepEqual(result.names, ["demo.test"]);
  assert.deepEqual(result.chain, ["demo.test"]);
  assert.equal(result.protocol, "TLSv1.3");
  assert.deepEqual(result.key, { type: "RSA", bits: 2048 });
  assert.match(result.fingerprint, /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
  const row = toRow("demo.test", result);
  assert.equal(row.reason, "self-signed");
  assert.ok(row.days >= 88 && row.days <= 90);
});

test("notices a certificate for another name", async () => {
  const result = await checkDomain("other.test", { port: server.address().port, lookup: local });
  assert.equal(result.nameMatches, false);
});

test("a site that never answers times out", async () => {
  const result = await checkDomain("slow.test", { port: silent.address().port, lookup: local, total: 200 });
  assert.deepEqual(result, { domain: "slow.test", ok: false, error: "ETIMEDOUT" });
});

test("a dropped connection gets another try", async () => {
  let calls = 0;
  const flaky = net.createServer(socket => {
    socket.on("error", () => {});
    calls += 1;
    if (calls < 3) return socket.resetAndDestroy();
    const onward = net.connect(server.address().port, "127.0.0.1");
    onward.on("error", () => {});
    socket.pipe(onward).pipe(socket);
  });
  await listen(flaky);
  const result = await checkDomain("demo.test", { port: flaky.address().port, lookup: local });
  assert.equal(result.ok, true);
  assert.equal(calls, 3);
  flaky.close();
});

test("a site that keeps dropping connections is reported, and a refused one isn't retried", async () => {
  let calls = 0;
  const broken = net.createServer(socket => { calls += 1; socket.on("error", () => {}); socket.resetAndDestroy(); });
  await listen(broken);
  const port = broken.address().port;
  assert.equal((await checkDomain("demo.test", { port, lookup: local, tries: 2 })).error, "ECONNRESET");
  assert.equal(calls, 2);
  await new Promise(resolve => broken.close(resolve));
  const started = performance.now();
  assert.equal((await checkDomain("demo.test", { port, lookup: local })).error, "ECONNREFUSED");
  assert.ok(performance.now() - started < 200);
});

test("private and local addresses are refused", () => {
  for (const [address, family] of [["127.0.0.1", 4], ["10.1.2.3", 4], ["172.20.0.1", 4], ["192.168.1.1", 4], ["169.254.169.254", 4], ["::1", 6], ["fd00::1", 6], ["::ffff:127.0.0.1", 6]]) assert.ok(isPrivate(address, family), address);
  for (const [address, family] of [["93.184.215.14", 4], ["172.32.0.1", 4], ["2606:4700::1111", 6]]) assert.ok(!isPrivate(address, family), address);
});

const call = async (method, domains) => {
  const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
  await handler({ method, query: { domains } }, res);
  return res;
};

test("the API rejects bad requests", async () => {
  assert.equal((await call("POST", "example.com")).code, 405);
  assert.equal((await call("GET", undefined)).code, 400);
  assert.equal((await call("GET", "not a domain,localhost")).code, 400);
  assert.equal((await call("GET", Array.from({ length: 31 }, (_, i) => `a${i}.com`).join(","))).code, 400);
});
