// The real session is a cookie that scripts can't read. This flag only decides which links to show.
const FLAG = "sslwatch-signed-in";

export const looksSignedIn = () => { try { return window.localStorage.getItem(FLAG) === "1"; } catch { return false; } };
export const setSignedIn = on => { try { if (on) window.localStorage.setItem(FLAG, "1"); else window.localStorage.removeItem(FLAG); } catch { /* storage is optional */ } };

async function read(response) {
  const data = await response.json().catch(() => ({}));
  if (response.ok) return data;
  if (response.status === 401) setSignedIn(false);
  throw Object.assign(new Error(data.error ?? "Something went wrong. Try again."), { status: response.status });
}

const offline = () => { throw new Error("Couldn't reach SSL Watch. Check your connection and try again."); };

export const getAccount = () => fetch("/api/account").catch(offline).then(read);
export const send = (action, body = {}) =>
  fetch("/api/account", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, ...body }) }).catch(offline).then(read);
