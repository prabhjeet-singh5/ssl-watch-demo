import { useSyncExternalStore } from "react";

const subscribe = notify => {
  window.addEventListener("popstate", notify);
  window.addEventListener("pathchange", notify);
  return () => { window.removeEventListener("popstate", notify); window.removeEventListener("pathchange", notify); };
};

export const usePath = () => useSyncExternalStore(subscribe, () => window.location.pathname);

export function go(to, { replace = false } = {}) {
  window.history[replace ? "replaceState" : "pushState"](null, "", to);
  window.dispatchEvent(new Event("pathchange"));
  window.scrollTo(0, 0);
}

export function Link({ to, ...props }) {
  const follow = event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button) return;
    event.preventDefault();
    go(to);
  };
  return <a href={to} onClick={follow} {...props} />;
}
