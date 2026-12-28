import { useEffect, useState } from "react";
import { toReminder } from "../lib/exports.js";
import { checksFor, PROBLEMS } from "../lib/status.js";
import Domain from "./Domain.jsx";
import { download } from "./download.js";
import Seal from "./Seal.jsx";

const CHECK_WORDS = { true: "Pass", false: "Fail", null: "Not tested" };

function Facts({ row }) {
  const { result } = row;
  if (!result?.ok) return <p className="facts-empty">There's no certificate to read, because the site didn't send one.</p>;
  const facts = [
    ["Issued by", result.issuer || "Not stated"],
    ["Valid", `${row.issued} to ${row.expiry}`],
    ["Covers", result.names.length ? `${result.names.slice(0, 4).join(", ")}${result.nameCount > 4 ? ` and ${result.nameCount - 4} more` : ""}` : "No names listed"],
    ["Chain", result.chain.join(" › ")],
    ["Connection", [result.protocol, result.cipher].filter(Boolean).join(", ")],
    ["Key", result.key.bits ? `${result.key.type}, ${result.key.bits} bits` : result.key.type],
    ["Answered in", `${result.ms} ms`],
    ["Fingerprint", result.fingerprint.replaceAll(":", "").match(/.{1,4}/g).join(" ")],
  ];
  return <dl className="facts">{facts.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>;
}

export default function Stage({ row, about, onRemove }) {
  const [view, setView] = useState("seal");
  const [copied, setCopied] = useState(false);
  useEffect(() => setCopied(false), [row.domain]);

  const copyLink = async () => {
    const url = new URL(window.location.href);
    url.search = `?site=${encodeURIComponent(row.domain)}`;
    try {
      await navigator.clipboard.writeText(url.href);
      setCopied(true);
    } catch {
      window.prompt("Copy this link", url.href);
    }
  };

  return (
    <section className={`stage ${row.status}`} id="stage" aria-label="Selected certificate">
      <div className="stage-tabs" role="group" aria-label="Certificate view">
        <button aria-pressed={view === "seal"} onClick={() => setView("seal")}>Seal</button>
        <button aria-pressed={view === "facts"} onClick={() => setView("facts")}>Details</button>
      </div>

      <div className="stage-body">{view === "seal" ? <Seal row={row} live /> : <Facts row={row} />}</div>

      <div className="stage-text" aria-live="polite">
        <h2><Domain name={row.domain} /></h2>
        <p className="verdict">{row.note}</p>
        <p className="about">{PROBLEMS[row.reason]?.fix ?? about}</p>
      </div>

      <ul className="checks" aria-label="Checks">
        {checksFor(row).map(({ label, pass }) => (
          <li key={label} data-pass={String(pass)}>
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
              {pass === true && <path d="M3 8.5l3.2 3.2L13 4.8" />}
              {pass === false && <path d="M4 4l8 8M12 4l-8 8" />}
              {pass === null && <path d="M4 8h8" />}
            </svg>
            {label}<span className="sr-only">: {CHECK_WORDS[pass]}</span>
          </li>
        ))}
      </ul>

      <div className="stage-actions">
        {row.reason === "ok" && (
          <button onClick={() => download(`renew-${row.domain}.ics`, "text/calendar", toReminder(row))}>Add renewal reminder</button>
        )}
        <button onClick={copyLink}>{copied ? "Link copied" : "Copy link"}</button>
        {onRemove && <button onClick={onRemove}>Remove site</button>}
      </div>
    </section>
  );
}
