import { DAY_MS, STATUS_LABELS } from "./status.js";

// Quote every cell, and stop a spreadsheet from running a cell as a formula.
const cell = value => {
  const text = String(value ?? "");
  return `"${(/^[=+\-@]/.test(text) ? `'${text}` : text).replaceAll('"', '""')}"`;
};

export function toCsv(rows) {
  const clients = rows.some(row => row.client);
  const head = ["Domain", ...(clients ? ["Client"] : []), "Status", "Result", "Issued", "Expires", "Days left", "Issuer", "TLS version", "Response (ms)"];
  const body = rows.map(row => [row.domain, ...(clients ? [row.client] : []), STATUS_LABELS[row.status], row.note, row.issued, row.expiry, row.days < 0 ? `${-row.days} days overdue` : row.days, row.result?.issuer, row.result?.protocol, row.result?.ms]);
  return [head, ...body].map(line => line.map(cell).join(",")).join("\r\n");
}

/** An all-day calendar reminder two weeks before expiry, or today if that has passed. */
export function toReminder({ domain, expiry }, now = Date.now()) {
  const day = time => new Date(time).toISOString().slice(0, 10).replaceAll("-", "");
  const start = Math.max(Date.parse(expiry) - 14 * DAY_MS, now);
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//SSL Watch//Demo//EN", "BEGIN:VEVENT",
    `UID:${domain}-${expiry}@ssl-watch`,
    `DTSTAMP:${new Date(now).toISOString().replace(/[-:]|\.\d+/g, "")}`,
    `DTSTART;VALUE=DATE:${day(start)}`,
    `DTEND;VALUE=DATE:${day(start + DAY_MS)}`,
    `SUMMARY:Renew certificate for ${domain}`,
    `DESCRIPTION:The certificate for ${domain} expires on ${expiry}.`,
    "END:VEVENT", "END:VCALENDAR", "",
  ].join("\r\n");
}
