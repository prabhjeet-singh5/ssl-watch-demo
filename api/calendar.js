import { fromCalendarKey } from "../lib/accounts.js";
import { remindersFor, toCalendar } from "../lib/calendar.js";
import { checkDomain } from "../lib/checkDomain.js";
import { toRow } from "../lib/status.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "private, no-store");
  try {
    const account = await fromCalendarKey(req.query.id, req.query.key);
    if (!account) return res.status(404).send("This calendar link isn't valid any more. Copy a new one from SSL Watch.");
    const rows = await Promise.all(account.sites.map(async ({ domain, client }) => ({ ...toRow(domain, await checkDomain(domain, { total: 8000 })), client })));
    res.setHeader("Content-Type", "text/calendar; charset=utf-8");
    return res.status(200).send(toCalendar(remindersFor(rows, account.reminderDays)));
  } catch (error) {
    console.error("calendar", error?.name, error?.message);
    return res.status(503).send("Reminders aren't available right now.");
  }
}
