import { useEffect, useMemo, useState } from "react";
import Domain from "./Domain.jsx";
import { toCsv } from "../lib/exports.js";
import { cleanDomain, countByStatus, isDomain, plural, selfTest, sortRows, STATUS_LABELS, toRow } from "../lib/status.js";
import { looksSignedIn } from "./account.js";
import { DEMO_SITES } from "./demoSites.js";
import { download } from "./download.js";
import { Link } from "./router.jsx";
import Seal from "./Seal.jsx";
import Stage from "./Stage.jsx";
import { useChecks } from "./useChecks.js";

const STORAGE_KEY = "sslwatch-demo-sites";
const MAX_ADDED = 10;
const FIRST_SITE = "example.com";
const PROFILE_URL = "https://www.linkedin.com/in/prabhjeet-singh-thukral-3303a132a/";
const SITE_INFO = new Map(DEMO_SITES.map(site => [site.domain, site]));
const VIEWS = [["seals", "Seals"], ["timeline", "Timeline"], ["table", "Table"]];

function loadAdded() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(saved) ? saved.filter(isDomain).slice(0, MAX_ADDED) : [];
  } catch {
    return [];
  }
}

/** A shared link looks like /?site=example.net */
function sharedSite() {
  const site = cleanDomain(new URLSearchParams(window.location.search).get("site") ?? "");
  return isDomain(site) ? site : null;
}

function Seals({ rows, selected, onSelect }) {
  return (
    <ul className="seals">
      {rows.map(row => (
        <li key={row.domain}>
          <button className={row.status} aria-pressed={row.domain === selected} onClick={() => onSelect(row.domain)}>
            <Seal row={row} selected={row.domain === selected} />
            <b><Domain name={row.domain} /></b>
            <span>{row.note}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function Timeline({ rows, selected, onSelect }) {
  const running = rows.filter(row => row.reason === "ok");
  const stopped = rows.filter(row => row.reason && row.reason !== "ok");
  const span = Math.max(90, ...running.map(row => row.days));
  const marks = [0, 1, 2, 3].map(i => Math.round((span * i) / 3));
  return (
    <div className="timeline">
      {running.length > 0 && (
        <div className="axis" aria-hidden="true">{marks.map(days => <span key={days}>{days === 0 ? "Today" : `${days} days`}</span>)}</div>
      )}
      <ul>
        {[...running].sort((a, b) => a.days - b.days).map(row => (
          <li key={row.domain}>
            <button className={row.status} aria-pressed={row.domain === selected} onClick={() => onSelect(row.domain)}>
              <span className="bar" style={{ width: `${Math.max(1, (row.days / span) * 100)}%` }} />
              <b>{row.domain}</b><span>{row.note}</span>
            </button>
          </li>
        ))}
        {stopped.map(row => (
          <li key={row.domain}>
            <button className="broken" aria-pressed={row.domain === selected} onClick={() => onSelect(row.domain)}><b>{row.domain}</b><span>{row.note}</span></button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Table({ rows, selected, onSelect }) {
  return (
    <div className="table-wrap" tabIndex={0} role="region" aria-label="Site table">
      <table>
        <thead><tr><th scope="col">Site</th><th scope="col">Status</th><th scope="col">Expires</th><th scope="col">TLS</th><th scope="col">Answered in</th></tr></thead>
        <tbody>
          {rows.map(row => (
            <tr key={row.domain} className={row.status} data-selected={row.domain === selected}>
              <td><button onClick={() => onSelect(row.domain)}>{row.domain}</button></td>
              <td>{STATUS_LABELS[row.status]}<small>{row.note}</small></td>
              <td>{row.expiry ?? "None"}</td>
              <td>{row.result?.protocol?.replace("TLSv", "") ?? "None"}</td>
              <td>{row.result?.ms ? `${row.result.ms} ms` : "No answer"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function Home() {
  const [shared] = useState(sharedSite);
  const [added, setAdded] = useState(() => {
    const saved = loadAdded();
    return shared && !SITE_INFO.has(shared) && !saved.includes(shared) ? [shared, ...saved].slice(0, MAX_ADDED) : saved;
  });
  const [selected, setSelected] = useState(shared ?? FIRST_SITE);
  const { results, checkedAt, checking, error, runCheck } = useChecks();
  const [signedIn] = useState(looksSignedIn);
  const [input, setInput] = useState("");
  const [inputError, setInputError] = useState("");
  const [filter, setFilter] = useState("all");
  const [view, setView] = useState("seals");

  const domains = useMemo(() => [...new Set([...added, ...DEMO_SITES.map(site => site.domain)])], [added]);

  useEffect(() => {
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(added)); } catch { /* storage is optional */ }
  }, [added]);

  useEffect(() => { runCheck(domains); }, []); // first load only

  const rows = useMemo(() => sortRows(domains.map(domain => toRow(domain, results[domain]))), [domains, results]);
  const counts = countByStatus(rows);
  const test = selfTest(DEMO_SITES, rows);
  const visible = filter === "all" ? rows : rows.filter(row => row.status === filter);
  const current = rows.find(row => row.domain === selected) ?? rows[0];

  const select = domain => {
    setSelected(domain);
    if (window.matchMedia("(max-width: 900px)").matches) document.getElementById("stage").scrollIntoView();
  };

  const checkSite = event => {
    event.preventDefault();
    const domain = cleanDomain(input);
    if (!isDomain(domain)) return setInputError("Enter a domain, such as example.net");
    if (!domains.includes(domain)) {
      if (added.length >= MAX_ADDED) return setInputError(`You've added ${MAX_ADDED} sites, which is the limit. Remove one first.`);
      setAdded(list => [domain, ...list]);
    }
    setInput("");
    setFilter("all");
    select(domain);
    runCheck([domain]);
  };

  const remove = domain => {
    setAdded(list => list.filter(item => item !== domain));
    setSelected(FIRST_SITE);
  };

  return (
    <main className="page">
      <div className="top">
        <p className="wordmark">SSL Watch</p>
        <nav aria-label="Main">
          {signedIn ? <Link to="/sites" className="quiet">My sites</Link> : <><Link to="/login" className="quiet">Sign in</Link><Link to="/signup" className="quiet">Create account</Link></>}
        </nav>
      </div>

      <section className="intro">
        <h1 tabIndex={-1}>Stop missing SSL renewals</h1>
        <p>For people who look after many websites. Put them all in one table, see which certificates need you, and get every renewal date in your calendar.</p>
        <div className="actions">
          {signedIn ? <Link to="/sites" className="button">Open my sites</Link> : <Link to="/signup" className="button">Track my websites</Link>}
          <a href="#how" className="button line">How it works</a>
        </div>
        <form onSubmit={checkSite} noValidate>
          <label htmlFor="site">Or check one site now, no account needed</label>
          <div>
            <input id="site" value={input} onChange={e => { setInput(e.target.value); setInputError(""); }} placeholder="example.net" inputMode="url"
              autoComplete="off" autoCapitalize="none" spellCheck="false" aria-invalid={Boolean(inputError)} aria-describedby={inputError ? "site-error" : undefined} />
            <button type="submit">Check site</button>
          </div>
          {inputError && <p id="site-error" className="error" role="alert">{inputError}</p>}
        </form>
      </section>

      <Stage row={current} about={SITE_INFO.get(current.domain)?.about ?? "Added by you, saved only in this browser."} onRemove={added.includes(current.domain) ? () => remove(current.domain) : null} />

      <div className="list">
        <section className="how" id="how" aria-labelledby="how-title">
          <h2 id="how-title">Reminders don't come, or come to the wrong inbox</h2>
          <p>Let's Encrypt <a href="https://letsencrypt.org/2025/06/26/expiration-notification-service-has-ended" target="_blank" rel="noreferrer">stopped sending expiry emails</a> in June 2025. If you look after several sites, the first you hear of an expired certificate may be an angry client. SSL Watch gives you one place to look.</p>
          <ol>
            <li><b>Create an account</b><span>An email and a password. Your list is private to you.</span></li>
            <li><b>Paste your websites</b><span>Up to 100 at once. Add a client name so you know whose site it is.</span></li>
            <li><b>Subscribe in your calendar</b><span>You get reminders 30, 14, 7 and 1 day before each certificate expires.</span></li>
          </ol>
          {!signedIn && <Link to="/signup" className="button">Create a free account</Link>}
        </section>

        <h2 className="try">Try it on {DEMO_SITES.length} test sites</h2>
        {error && <p className="error page-error" role="alert">{error}</p>}
        <div className="filters" role="group" aria-label="Filter by status">
          {[["all", "All", rows.length], ["valid", "Working", counts.valid], ["soon", "Expiring soon", counts.soon], ["broken", "Broken", counts.broken]].map(([id, label, count]) => (
            <button key={id} className={id} aria-pressed={filter === id} onClick={() => setFilter(id)}><strong>{checkedAt ? count : "–"}</strong>{label}</button>
          ))}
        </div>
        <div className="list-bar">
          <p>Some are broken on purpose. Each seal is drawn from the certificate's own fingerprint, and it breaks when the certificate does.</p>
          <div className="views" role="group" aria-label="View">
            {VIEWS.map(([id, label]) => <button key={id} aria-pressed={view === id} onClick={() => setView(id)}>{label}</button>)}
          </div>
        </div>

        {visible.length === 0 ? <p className="none">No sites here. Choose All to see every site.</p>
          : view === "seals" ? <Seals rows={visible} selected={current.domain} onSelect={select} />
          : view === "timeline" ? <Timeline rows={visible} selected={current.domain} onSelect={select} />
          : <Table rows={visible} selected={current.domain} onSelect={select} />}

        <div className="list-tools">
          <span>{checkedAt ? `Checked at ${checkedAt.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}` : "Not checked yet"}</span>
          <button className="quiet" onClick={() => runCheck(domains)} disabled={checking}>{checking ? "Checking…" : "Check again"}</button>
          <button className="quiet" onClick={() => download("ssl-watch-report.csv", "text/csv", `\uFEFF${toCsv(rows)}`)} disabled={!checkedAt}>Download report</button>
        </div>

        <section className="self-test">
          <h2>{test.total === 0 ? "Testing the checker…" : `The checker got ${test.passed} of ${test.total} right`}</h2>
          <p>Every test site has a known answer. SSL Watch compares its own results with those answers on each check.{test.silent.length > 0 && ` ${plural(test.silent.length, "test site")} didn't answer this time, so ${test.silent.length === 1 ? "it isn't" : "they aren't"} counted.`}</p>
          {test.mismatches.length > 0 && <ul>{test.mismatches.map(item => <li key={item.domain}><b>{item.domain}</b> should be {item.expected}, but came back {item.actual}.</li>)}</ul>}
        </section>

        <footer>
          <p>Built by <a href={PROFILE_URL} target="_blank" rel="noreferrer">Prabhjeet Singh</a>. {plural(DEMO_SITES.length, "test site")} from badssl.com, Let's Encrypt and IANA.</p>
        </footer>
      </div>
    </main>
  );
}
