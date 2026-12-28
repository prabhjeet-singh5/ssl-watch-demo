// Public sites that exist for testing TLS clients. Some are broken on purpose.
// "expect" is the result a correct checker should give, used by the self-test panel.
export const DEMO_SITES = [
  { domain: "example.com", expect: "ok", about: "Reserved example site" },
  { domain: "example.org", expect: "ok", about: "Reserved example site" },
  { domain: "badssl.com", expect: "ok", about: "Working certificate" },
  { domain: "sha256.badssl.com", expect: "ok", about: "SHA-256 signature" },
  { domain: "ecc256.badssl.com", expect: "ok", about: "Elliptic curve key" },
  { domain: "rsa2048.badssl.com", expect: "ok", about: "2048-bit RSA key" },
  { domain: "valid.x1.test-certs.letsencrypt.org", expect: "ok", about: "Let's Encrypt test site, RSA" },
  { domain: "valid.x2.test-certs.letsencrypt.org", expect: "ok", about: "Let's Encrypt test site, elliptic curve" },
  { domain: "expired.badssl.com", expect: "expired", about: "Expired on purpose" },
  { domain: "expired.x1.test-certs.letsencrypt.org", expect: "expired", about: "Expired on purpose" },
  { domain: "expired.x2.test-certs.letsencrypt.org", expect: "expired", about: "Expired on purpose" },
  { domain: "wrong.host.badssl.com", expect: "wrong-host", about: "Certificate for a different name" },
  { domain: "self-signed.badssl.com", expect: "self-signed", about: "Signed by itself" },
  { domain: "untrusted-root.badssl.com", expect: "untrusted", about: "Unknown certificate authority" },
  { domain: "incomplete-chain.badssl.com", expect: "incomplete-chain", about: "Missing a link in the chain" },
  { domain: "unreachable.invalid", expect: "unreachable", about: "Domain that can never exist" },
];
