// Runs the functions in /api inside `npm run dev` and `npm run preview`, so nothing else is needed locally.
// Accounts are kept in memory and disappear when the server stops.
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const FUNCTIONS = { "/api/check": "./api/check.js", "/api/account": "./api/account.js", "/api/calendar": "./api/calendar.js" };

async function run(req, res, next) {
  const url = new URL(req.url, "http://localhost");
  const file = FUNCTIONS[url.pathname];
  if (!file) return next();

  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  try { req.body = chunks.length ? JSON.parse(Buffer.concat(chunks)) : undefined; } catch { req.body = undefined; }
  req.query = Object.fromEntries(url.searchParams);
  req.cookies = Object.fromEntries((req.headers.cookie ?? "").split("; ").filter(Boolean).map(pair => [pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1)]));
  res.status = code => { res.statusCode = code; return res; };
  res.json = value => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(value)); };
  res.send = text => res.end(text);
  const { default: handler } = await import(pathToFileURL(resolve(file)).href);
  return handler(req, res);
}

const use = server => { server.middlewares.use((req, res, next) => { run(req, res, next).catch(next); }); };
export const devApi = { name: "dev-api", configureServer: use, configurePreviewServer: use };
