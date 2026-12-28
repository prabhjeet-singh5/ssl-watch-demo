import {
  addSites, deleteAccount, fromSession, removeSite, renameClient, renewCalendar, resetPassword, setReminders, signIn, signOut, signUp, UserError,
} from "../lib/accounts.js";

const COOKIE = "__Host-sslwatch";
const setCookie = (res, value, maxAge) => res.setHeader("Set-Cookie", `${COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`);

const OPEN = { signup: signUp, signin: signIn, reset: resetPassword };
const SIGNED_IN = {
  add: addSites,
  remove: async (me, body) => ({ account: await removeSite(me, body) }),
  rename: async (me, body) => ({ account: await renameClient(me, body) }),
  reminders: async (me, body) => ({ account: await setReminders(me, body) }),
  "new-link": async me => ({ account: await renewCalendar(me) }),
};

/** Only this site's own pages may change anything. */
function fromOwnPage(req) {
  try {
    return new URL(req.headers.origin).host === req.headers.host && req.headers["content-type"]?.startsWith("application/json");
  } catch {
    return false;
  }
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  try {
    if (req.method === "GET") {
      const me = await fromSession(req.cookies?.[COOKIE]);
      return me ? res.status(200).json({ account: me.account }) : res.status(401).json({ error: "Sign in to see your sites" });
    }
    if (req.method !== "POST") return res.status(405).json({ error: "Use GET or POST" });
    if (!fromOwnPage(req)) return res.status(403).json({ error: "This request didn't come from SSL Watch" });

    const { action, ...body } = req.body ?? {};
    if (Object.hasOwn(OPEN, action)) {
      const ip = String(req.headers["x-real-ip"] ?? "");
      const { session, maxAge, ...reply } = await OPEN[action](body, ip);
      setCookie(res, session, maxAge);
      return res.status(200).json(reply);
    }

    const me = await fromSession(req.cookies?.[COOKIE]);
    if (action === "signout" || action === "delete") {
      if (me) await (action === "delete" ? deleteAccount(me) : signOut(me));
      setCookie(res, "", 0);
      return res.status(200).json({});
    }
    if (!me) return res.status(401).json({ error: "You've been signed out. Sign in again." });
    if (!Object.hasOwn(SIGNED_IN, action)) return res.status(400).json({ error: "Unknown action" });
    return res.status(200).json(await SIGNED_IN[action](me, body));
  } catch (error) {
    if (error instanceof UserError) return res.status(error.status).json({ error: error.message });
    console.error("account", error?.name, error?.message);
    return res.status(503).json({ error: "Accounts aren't available right now. Try again in a few minutes." });
  }
}
