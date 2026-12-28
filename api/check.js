import { checkDomain } from "../lib/checkDomain.js";
import { cleanDomain, isDomain } from "../lib/status.js";

const MAX_DOMAINS = 30;

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Use GET" });
  }

  const domains = [...new Set(String(req.query.domains ?? "").split(",").map(cleanDomain).filter(isDomain))];
  if (!domains.length) return res.status(400).json({ error: "Add at least one valid domain, for example ?domains=example.com" });
  if (domains.length > MAX_DOMAINS) return res.status(400).json({ error: `Check up to ${MAX_DOMAINS} domains at a time` });

  const results = await Promise.all(domains.map(domain => checkDomain(domain)));
  res.setHeader("Cache-Control", "no-store");
  res.status(200).json({ checkedAt: new Date().toISOString(), results });
}
