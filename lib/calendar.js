import { DAY_MS, plural, PROBLEMS } from "./status.js";

const day = time => new Date(time).toISOString().slice(0, 10).replaceAll("-", "");
const escape = text => text.replace(/[\\;,]/g, "\\$&").replace(/\r?\n/g, "\\n");

/** Calendar files wrap lines at 75 bytes, and the next line starts with a space. */
function fold(line) {
  const parts = [];
  let current = "";
  for (const char of line) {
    if (Buffer.byteLength(current + char) > (parts.length ? 74 : 75)) { parts.push(current); current = ""; }
    current += char;
  }
  return [...parts, current].join("\r\n ");
}

/**
 * Every reminder for every site, built from the certificates as they are now.
 * Renew a certificate and its old reminders disappear the next time the calendar refreshes.
 */
export function remindersFor(rows, reminderDays, now = Date.now()) {
  const today = Math.floor(now / DAY_MS) * DAY_MS;
  return rows.flatMap(({ domain, client, result, status, days, expiry, note, reason }) => {
    const site = client ? `${domain} (${client})` : domain;
    if (status === "broken") {
      return [{ id: `broken-${domain}`, date: today, title: `${reason === "unreachable" ? "Check" : "Fix"} ${site}: ${note.toLowerCase()}`, detail: PROBLEMS[reason].fix }];
    }
    if (!result?.ok) return [];
    const end = Date.parse(expiry);
    const life = (end - Date.parse(result.validFrom)) / DAY_MS;
    const early = reminderDays
      .filter(before => before < life / 2 && end - before * DAY_MS >= today)
      .map(before => ({ id: `${before}-${domain}-${expiry}`, date: end - before * DAY_MS, title: `Renew ${site}: ${plural(before, "day")} left`, detail: `The certificate for ${domain} expires on ${expiry}.` }));
    return days >= 0 ? [...early, { id: `last-${domain}-${expiry}`, date: end, title: `${site} expires today`, detail: `Visitors will see a security warning on ${domain} until the certificate is renewed.` }] : early;
  }).sort((a, b) => a.date - b.date);
}

export function toCalendar(reminders, now = Date.now()) {
  const stamp = new Date(now).toISOString().replace(/[-:]|\.\d+/g, "");
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//SSL Watch//Reminders//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "X-WR-CALNAME:SSL Watch renewals", "REFRESH-INTERVAL;VALUE=DURATION:PT6H", "X-PUBLISHED-TTL:PT6H",
    ...reminders.flatMap(({ id, date, title, detail }) => [
      "BEGIN:VEVENT", `UID:${id}@ssl-watch`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${day(date)}`, `DTEND;VALUE=DATE:${day(date + DAY_MS)}`,
      `SUMMARY:${escape(title)}`, `DESCRIPTION:${escape(detail)}`, "TRANSP:TRANSPARENT",
      "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${escape(title)}`, "TRIGGER:PT9H", "END:VALARM", "END:VEVENT",
    ]),
    "END:VCALENDAR", "",
  ].map(fold).join("\r\n");
}
