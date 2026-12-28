import dns from "node:dns";
import { BlockList } from "node:net";
import tls from "node:tls";

// Visitors can type any domain, so never connect to private or local addresses.
const blocked = new BlockList();
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.168.0.0", 16], ["224.0.0.0", 3]]) blocked.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [["::", 127], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8]]) blocked.addSubnet(net, bits, "ipv6");

export function isPrivate(address, family) {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped) return blocked.check(mapped[1], "ipv4");
  return blocked.check(address, family === 6 ? "ipv6" : "ipv4");
}

export function publicLookup(hostname, options, callback) {
  dns.lookup(hostname, options, (error, address, family) => {
    if (error) return callback(error);
    const found = Array.isArray(address) ? address : [{ address, family }];
    if (found.some(item => isPrivate(item.address, item.family))) {
      return callback(Object.assign(new Error("Private address"), { code: "EPRIVATE" }));
    }
    callback(null, address, family);
  });
}

/** Certificate names from the site up to its authority. Newer site certificates have no CN, so use the domain they cover. */
function readChain(cert, covered) {
  const names = [];
  for (let item = cert; item && names.length < 6; item = item.issuerCertificate) {
    names.push(item.subject?.CN || (item === cert && covered) || item.subject?.O || "Unnamed");
    if (item.issuerCertificate === item || item.issuerCertificate?.fingerprint256 === item.fingerprint256) break;
  }
  return names;
}

// Busy servers drop connections now and then, so these errors get another try before a site is called broken.
const PASSING = new Set(["ECONNRESET", "ETIMEDOUT", "EAI_AGAIN", "EPIPE"]);

/** Read a site's certificate, trying again within `total` milliseconds if the connection drops. */
export async function checkDomain(domain, { total = 12_000, tries = 4, ...options } = {}) {
  const deadline = performance.now() + total;
  for (let attempt = 1; ; attempt += 1) {
    const result = await readCertificate(domain, { ...options, timeout: Math.min(4000 * attempt, deadline - performance.now()) });
    const pause = attempt * 250 + Math.random() * 250;
    if (result.ok || !PASSING.has(result.error) || attempt === tries || performance.now() + pause >= deadline) return result;
    await new Promise(resolve => setTimeout(resolve, pause));
  }
}

/** Open one TLS connection and read the certificate the site presents. */
function readCertificate(domain, { port = 443, host = domain, timeout, lookup = publicLookup }) {
  return new Promise(resolve => {
    const started = performance.now();
    // rejectUnauthorized is off so a bad certificate can be read and reported. No data is sent.
    const socket = tls.connect({ host, port, servername: domain, rejectUnauthorized: false, lookup });
    const finish = value => {
      clearTimeout(timer);
      socket.destroy();
      resolve({ domain, ...value });
    };
    const timer = setTimeout(() => finish({ ok: false, error: "ETIMEDOUT" }), timeout);

    socket.once("secureConnect", () => {
      const cert = socket.getPeerCertificate(true);
      if (!cert?.valid_to) return finish({ ok: false, error: "ENOCERT" });
      const names = (cert.subjectaltname ?? "").split(", ").filter(name => name.startsWith("DNS:")).map(name => name.slice(4));
      finish({
        ok: true,
        validFrom: new Date(cert.valid_from).toISOString(),
        validTo: new Date(cert.valid_to).toISOString(),
        issuer: cert.issuer?.O || cert.issuer?.CN || "",
        trusted: socket.authorized,
        trustError: socket.authorizationError ? String(socket.authorizationError) : null,
        nameMatches: !tls.checkServerIdentity(domain, cert),
        names: names.slice(0, 12),
        nameCount: names.length,
        chain: readChain(cert, names[0]),
        protocol: socket.getProtocol(),
        cipher: socket.getCipher()?.standardName ?? null,
        key: { type: cert.asn1Curve || cert.nistCurve ? "EC" : "RSA", bits: cert.bits ?? null },
        fingerprint: cert.fingerprint256,
        ms: Math.round(performance.now() - started),
      });
    });
    socket.on("error", error => finish({ ok: false, error: error.code || "EUNKNOWN" }));
  });
}
