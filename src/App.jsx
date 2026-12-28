import { useEffect, useRef } from "react";
import Auth from "./Auth.jsx";
import Home from "./Home.jsx";
import { usePath } from "./router.jsx";
import Sites from "./Sites.jsx";

const TITLES = {
  "/": "SSL Watch: stop missing SSL renewals",
  "/login": "Sign in to SSL Watch",
  "/signup": "Create your SSL Watch account",
  "/reset": "Reset your SSL Watch password",
  "/sites": "My sites on SSL Watch",
};

export default function App() {
  const path = usePath();
  const first = useRef(true);

  useEffect(() => {
    document.title = TITLES[path] ?? TITLES["/"];
    // Tell screen readers and keyboards that the page changed.
    if (!first.current) document.querySelector("h1")?.focus();
    first.current = false;
  }, [path]);

  if (path === "/sites") return <Sites />;
  if (path === "/login" || path === "/signup" || path === "/reset") return <Auth key={path} mode={path.slice(1)} />;
  return <Home />;
}
