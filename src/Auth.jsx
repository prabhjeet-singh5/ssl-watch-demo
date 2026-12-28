import { useEffect, useState } from "react";
import { looksSignedIn, send, setSignedIn } from "./account.js";
import { download } from "./download.js";
import { go, Link } from "./router.jsx";
import Seal from "./Seal.jsx";

const MODES = {
  signup: {
    title: "Create your account",
    intro: "Free, and you only need an email and a password. SSL Watch doesn't send email, so there's nothing to confirm.",
    button: "Create account",
    busy: "Creating account…",
    side: ["For people who look after many websites", "Agencies, freelancers and anyone whose renewal reminders don't arrive or get missed."],
  },
  login: {
    title: "Sign in",
    intro: "See every site you look after, and which certificates need you today.",
    button: "Sign in",
    busy: "Signing in…",
    side: ["Your sites are waiting", "Your list is private. Only someone signed in to your account can open it."],
  },
  reset: {
    title: "Reset your password",
    intro: "Use the recovery code you saved when you created your account.",
    button: "Set new password",
    busy: "Saving…",
    side: ["Back in with your recovery code", "A reset signs you out everywhere else and gives you a new code."],
  },
};

const ACTIONS = { signup: "signup", login: "signin", reset: "reset" };

function Password({ id, label, value, onChange, isNew }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="input-row">
        <input id={id} name="password" type={shown ? "text" : "password"} required value={value} onChange={onChange}
          autoComplete={isNew ? "new-password" : "current-password"} aria-describedby={isNew ? `${id}-hint` : undefined} />
        <button type="button" onClick={() => setShown(!shown)} aria-label={shown ? "Hide password" : "Show password"}>{shown ? "Hide" : "Show"}</button>
      </div>
      {isNew && <p id={`${id}-hint`} className="hint">At least 10 characters. A few unrelated words work well.</p>}
    </div>
  );
}

function RecoveryCode({ code, email }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(code); setCopied(true); } catch { /* the code is on screen to copy by hand */ }
  };
  return (
    <div className="auth-form">
      <h1 tabIndex={-1}>Save your recovery code</h1>
      <p className="lead">This is the only way back in if you forget your password. We can't show it again or email it to you.</p>
      <p className="code">{code}</p>
      <div className="actions">
        <button className="button line" onClick={copy}>{copied ? "Code copied" : "Copy code"}</button>
        <button className="button line" onClick={() => download("ssl-watch-recovery-code.txt", "text/plain", `SSL Watch recovery code for ${email}\n\n${code}\n`)}>Download code</button>
      </div>
      <button className="button" onClick={() => go("/sites")}>I've saved it, open my sites</button>
    </div>
  );
}

export default function Auth({ mode }) {
  const text = MODES[mode];
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [saved, setSaved] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => { if (mode !== "reset" && looksSignedIn()) go("/sites", { replace: true }); }, [mode]);

  const type = save => event => { save(event.target.value); setError(""); };

  const submit = async event => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const reply = await send(ACTIONS[mode], { email, password, recoveryCode });
      setSignedIn(true);
      if (reply.recoveryCode) setSaved(reply.recoveryCode);
      else go("/sites");
    } catch (problem) {
      setError(problem.message);
      setBusy(false);
    }
  };

  // The seal on the left is drawn from the email as it's typed.
  const seal = { domain: "account", status: "valid", reason: "ok", lifeLeft: 1, result: { ok: true, fingerprint: email.trim().toLowerCase() || "SSL Watch", issuer: "SSL Watch" } };

  return (
    <main className="page auth">
      <section className="stage valid" aria-label="What SSL Watch is for">
        <div className="stage-body"><Seal row={seal} live replay={false} /></div>
        <div className="stage-text"><h2>{text.side[0]}</h2><p className="about">{text.side[1]}</p></div>
      </section>

      <div className="top">
        <Link to="/" className="wordmark">SSL Watch</Link>
        <nav aria-label="Main">
          {mode === "signup" ? <Link to="/login" className="quiet">Sign in</Link> : <Link to="/signup" className="quiet">Create account</Link>}
        </nav>
      </div>

      {saved ? <RecoveryCode code={saved} email={email} /> : (
        <form className="auth-form" onSubmit={submit}>
          <h1 tabIndex={-1}>{text.title}</h1>
          <p className="lead">{text.intro}</p>
          <div className="field">
            <label htmlFor="email">Email</label>
            <input id="email" name="email" type="email" required autoComplete="username" autoCapitalize="none" spellCheck="false" value={email} onChange={type(setEmail)} />
          </div>
          {mode === "reset" && (
            <div className="field">
              <label htmlFor="recovery">Recovery code</label>
              <input id="recovery" name="recovery" required autoComplete="off" spellCheck="false" placeholder="XXXXX-XXXXX-XXXXX-XXXXX" value={recoveryCode} onChange={type(setRecoveryCode)} />
            </div>
          )}
          <Password id="password" label={mode === "reset" ? "New password" : "Password"} value={password} onChange={type(setPassword)} isNew={mode !== "login"} />
          {error && <p className="error" role="alert">{error}</p>}
          <button className="button" type="submit" disabled={busy}>{busy ? text.busy : text.button}</button>
          <p className="switch">
            {mode === "signup" && <>Already have an account? <Link to="/login">Sign in</Link></>}
            {mode === "login" && <>New here? <Link to="/signup">Create an account</Link><br />Forgot your password? <Link to="/reset">Use your recovery code</Link></>}
            {mode === "reset" && <>Remembered it? <Link to="/login">Sign in</Link></>}
          </p>
        </form>
      )}
    </main>
  );
}
