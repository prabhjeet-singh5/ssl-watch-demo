import { useEffect, useMemo, useState } from "react";
import { toCsv } from "../lib/exports.js";
import { countByStatus, plural, PROBLEMS, sortRows, STATUS_LABELS, toRow } from "../lib/status.js";
import { getAccount, send, setSignedIn } from "./account.js";
import Domain from "./Domain.jsx";
import { download } from "./download.js";
import { go, Link } from "./router.jsx";
import Seal from "./Seal.jsx";
import { useChecks } from "./useChecks.js";

const REMINDER_DAYS = [30, 14, 7, 1];

function headline(total, counts, checkedAt, checking) {
  if (!total) return "Add the websites you look after";
  if (!checkedAt) return checking ? `Checking ${plural(total, "site")}…` : `${plural(total, "site")} on your list`;
  const need = counts.broken + counts.soon;
  if (need) return `${need} of ${plural(total, "site")} ${need === 1 ? "needs" : "need"} attention`;
  return total === 1 ? "Your site is fine" : `All ${total} sites are fine`;
}

function AddSites({ onAdd, first }) {
  const [text, setText] = useState("");
  const [client, setClient] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async event => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await onAdd(text, client);
      setText("");
      setClient("");
    } catch (problem) {
      setError(problem.message);
    }
    setBusy(false);
  };

  return (
    <form className="add" onSubmit={submit}>
      <div className="field">
        <label htmlFor="websites">Websites</label>
        <textarea id="websites" rows={first ? 5 : 2} required value={text} onChange={e => { setText(e.target.value); setError(""); }} placeholder={first ? "example.com\nexample.org\nshop.example.net" : "example.com, example.org"}
          autoCapitalize="none" spellCheck="false" aria-describedby="websites-hint" />
        <p id="websites-hint" className="hint">Paste as many as you like, separated by spaces, commas or new lines.</p>
      </div>
      <div className="field">
        <label htmlFor="client">Client or note (optional)</label>
        <input id="client" maxLength={60} value={client} onChange={e => setClient(e.target.value)} />
        <p className="hint">Added to every site in this batch.</p>
      </div>
      <button className="button" type="submit" disabled={busy}>{busy ? "Adding…" : "Add websites"}</button>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}

function ClientCell({ row, onSave }) {
  const [value, setValue] = useState(row.client);
  useEffect(() => setValue(row.client), [row.client]);
  const save = () => { if (value.trim() !== row.client) onSave(row.domain, value); };
  return (
    <input className="client" maxLength={60} value={value} placeholder="Add client" aria-label={`Client for ${row.domain}`}
      onChange={e => setValue(e.target.value)} onBlur={save} onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }} />
  );
}

function SiteTable({ rows, onRename, onRemove }) {
  return (
    <div className="site-table">
      <table>
        <thead><tr><th scope="col">Website</th><th scope="col">Client</th><th scope="col">Status</th><th scope="col">Expires</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>
          {rows.map(row => (
            <tr key={row.domain} className={row.status}>
              <td><div className="site"><Seal row={row} /><Link to={`/?site=${encodeURIComponent(row.domain)}`} aria-label={`See the certificate for ${row.domain}`}><Domain name={row.domain} /></Link></div></td>
              <td><ClientCell row={row} onSave={onRename} /></td>
              <td className="state"><b>{STATUS_LABELS[row.status]}</b><span>{row.note}</span>{row.status === "broken" && <small>{PROBLEMS[row.reason].fix}</small>}</td>
              <td className="expiry">{row.expiry ?? "Unknown"}{row.lifeLeft !== null && <span className="life" aria-hidden="true"><i style={{ width: `${row.lifeLeft * 100}%` }} /></span>}</td>
              <td className="act"><button onClick={() => onRemove(row)} aria-label={`Remove ${row.domain}`}>Remove</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Reminders({ account, onDays, onNewLink }) {
  const [copied, setCopied] = useState(false);
  const https = new URL(account.calendar, window.location.origin).href;
  const webcal = https.replace(/^https?:/, "webcal:");
  useEffect(() => setCopied(false), [account.calendar]);
  const copy = async () => {
    try { await navigator.clipboard.writeText(https); setCopied(true); } catch { window.prompt("Copy this link", https); }
  };
  const toggle = day => onDays(account.reminderDays.includes(day) ? account.reminderDays.filter(item => item !== day) : [...account.reminderDays, day]);

  return (
    <section className="block" aria-labelledby="reminders">
      <h2 id="reminders">Get reminders in your calendar</h2>
      <p className="lead">Subscribe once. Every site's renewal dates show up in the calendar you already use. Renew a certificate and its dates move on their own. A broken certificate stays on today until you fix it.</p>
      <fieldset>
        <legend>Remind me before a certificate expires</legend>
        {REMINDER_DAYS.map(day => (
          <label key={day}><input type="checkbox" checked={account.reminderDays.includes(day)} onChange={() => toggle(day)} /> {plural(day, "day")}</label>
        ))}
      </fieldset>
      <div className="actions">
        <a className="button" href={`https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`} target="_blank" rel="noreferrer">Add to Google Calendar</a>
        <a className="button line" href={webcal}>Add to Apple or Outlook</a>
        <button className="button line" onClick={copy}>{copied ? "Link copied" : "Copy calendar link"}</button>
      </div>
      <ul className="notes">
        <li>Google can take up to a day to pick up changes. To get alerts as well as dates, turn on notifications for this calendar in Google Calendar's settings.</li>
        <li>Anyone with your calendar link can see your site names. <button onClick={onNewLink}>Make a new link</button> if it gets out. The old one stops working.</li>
      </ul>
    </section>
  );
}

function AccountBlock({ email, onSignOut, onDelete }) {
  const [asking, setAsking] = useState(false);
  return (
    <section className="block" aria-labelledby="account">
      <h2 id="account">Your account</h2>
      <p className="lead">Signed in as {email}.</p>
      {asking ? (
        <div className="actions" role="alert">
          <p>This deletes your account and your list. It can't be undone.</p>
          <button className="button danger" onClick={onDelete}>Delete for good</button>
          <button className="button line" onClick={() => setAsking(false)}>Keep my account</button>
        </div>
      ) : (
        <div className="actions">
          <button className="button line" onClick={onSignOut}>Sign out</button>
          <button className="button line" onClick={() => setAsking(true)}>Delete account</button>
        </div>
      )}
    </section>
  );
}

export default function Sites() {
  const [account, setAccount] = useState(null);
  const [problem, setProblem] = useState("");
  const [notice, setNotice] = useState(null);
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const { results, checkedAt, checking, error, runCheck } = useChecks();

  /** Run a request. A lost session goes back to the sign-in page, anything else shows a message. */
  const attempt = async (work, { rethrow = false } = {}) => {
    try {
      setProblem("");
      return await work();
    } catch (failure) {
      if (failure.status === 401) go("/login", { replace: true });
      else if (rethrow) throw failure;
      else setProblem(failure.message);
      return null;
    }
  };

  const load = () => attempt(async () => {
    const { account: mine } = await getAccount();
    setSignedIn(true);
    setAccount(mine);
    runCheck(mine.sites.map(site => site.domain));
  });
  useEffect(() => { load(); }, []);

  const loaded = Boolean(account);
  useEffect(() => { if (loaded && document.activeElement === document.body) document.querySelector("h1").focus({ preventScroll: true }); }, [loaded]);

  const rows = useMemo(() => sortRows((account?.sites ?? []).map(site => ({ ...toRow(site.domain, results[site.domain]), client: site.client }))), [account, results]);
  const counts = countByStatus(rows);
  const words = search.trim().toLowerCase();
  const visible = rows.filter(row => (filter === "all" || row.status === filter) && `${row.domain} ${row.client}`.toLowerCase().includes(words));

  const add = (text, client) => attempt(async () => {
    const before = new Set(account.sites.map(site => site.domain));
    const reply = await send("add", { text, client });
    setAccount(reply.account);
    setFilter("all");
    setSearch("");
    setNotice({ text: [
      reply.added ? `Added ${plural(reply.added, "site")}.` : "",
      reply.repeated ? `${plural(reply.repeated, "site")} already on your list.` : "",
      reply.rejected.length ? `Couldn't read: ${reply.rejected.join(", ")}.` : "",
    ].filter(Boolean).join(" ") });
    runCheck(reply.account.sites.map(site => site.domain).filter(domain => !before.has(domain)));
  }, { rethrow: true });

  const change = (action, body) => attempt(async () => { setAccount((await send(action, body)).account); return true; });

  // Tick the box straight away, and put it back if the save fails.
  const setDays = async days => {
    const before = account;
    setAccount({ ...account, reminderDays: days });
    if (!(await change("reminders", { days }))) setAccount(before);
  };

  const remove = async row => {
    if (!(await change("remove", { domain: row.domain }))) return;
    setNotice({ text: `Removed ${row.domain}.`, undo: () => add(row.domain, row.client).catch(failure => setProblem(failure.message)) });
  };

  const leave = action => attempt(async () => {
    await send(action);
    setSignedIn(false);
    go(action === "delete" ? "/" : "/login");
  });

  return (
    <main className="mine">
      <div className="top">
        <Link to="/" className="wordmark">SSL Watch</Link>
        <nav aria-label="Main">
          <Link to="/" className="quiet">Check one site</Link>
          <button className="quiet" onClick={() => leave("signout")}>Sign out</button>
        </nav>
      </div>

      {!account ? (
        <div className="loading">
          <h1 tabIndex={-1}>{problem ? "Your sites didn't load" : "Opening your sites…"}</h1>
          {problem && <><p className="lead">{problem}</p><button className="button" onClick={load}>Try again</button></>}
        </div>
      ) : (
        <>
          <div className="mine-head">
            <h1 tabIndex={-1} aria-live="polite">{headline(rows.length, counts, checkedAt, checking)}</h1>
            {rows.length > 0 && (
              <div className="actions">
                <a className="button" href="#reminders">Get reminders</a>
                <button className="button line" onClick={() => runCheck(rows.map(row => row.domain))} disabled={checking}>{checking ? "Checking…" : "Check again"}</button>
                <button className="button line" onClick={() => download("ssl-watch-report.csv", "text/csv", `\uFEFF${toCsv(rows)}`)} disabled={!checkedAt}>Download report</button>
              </div>
            )}
          </div>

          {(problem || error) && <p className="error page-error" role="alert">{problem || error}</p>}

          {rows.length === 0 && <p className="lead first">Paste them below. SSL Watch checks each certificate right away, puts the ones that need you at the top, and gives you a calendar with every renewal date.</p>}
          <AddSites onAdd={add} first={rows.length === 0} />
          <p className="notice" role="status">{notice?.text} {notice?.undo && <button onClick={notice.undo}>Undo</button>}</p>

          {rows.length > 0 && (
            <>
              <div className="mine-bar">
                <div className="filters" role="group" aria-label="Filter by status">
                  {[["all", "All", rows.length], ["broken", "Broken", counts.broken], ["soon", "Expiring soon", counts.soon], ["valid", "Working", counts.valid]].map(([id, label, count]) => (
                    <button key={id} className={id} aria-pressed={filter === id} onClick={() => setFilter(id)}><strong>{checkedAt || id === "all" ? count : "–"}</strong>{label}</button>
                  ))}
                </div>
                <div className="field search"><label htmlFor="search">Search sites or clients</label><input id="search" type="search" value={search} onChange={e => setSearch(e.target.value)} /></div>
              </div>
              {visible.length ? <SiteTable rows={visible} onRename={(domain, client) => change("rename", { domain, client })} onRemove={remove} />
                : <p className="none">No sites match. Clear the search or choose All.</p>}
              <Reminders account={account} onDays={setDays} onNewLink={() => change("new-link")} />
            </>
          )}
          <AccountBlock email={account.email} onSignOut={() => leave("signout")} onDelete={() => leave("delete")} />
        </>
      )}
    </main>
  );
}
