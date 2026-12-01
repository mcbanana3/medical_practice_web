import React from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { BrowserRouter, useLocation } from "react-router-dom";

import "@fontsource/source-serif-4/400.css";
import "@fontsource/source-serif-4/600.css";
import "@fontsource/source-sans-3/400.css";
import "@fontsource/source-sans-3/600.css";
import "@fontsource/source-sans-3/700.css";

import "./styles.css";
import "./visual-refresh.css";

import App from "./App.jsx";
import "./frontend-polish.css";
const StaffApp = React.lazy(() => import("./staff/StaffApp.jsx"));

function Root() {
  const { pathname } = useLocation();

  return /^\/(?:staff|admin)(?:\/|$)/.test(pathname)
    ? <React.Suspense fallback={<main className="container section" role="status">Loading practice workspace…</main>}><StaffApp /></React.Suspense>
    : <App />;
}

const container = document.getElementById("root");

const application = (
  <React.StrictMode>
    <BrowserRouter>
      <Root />
    </BrowserRouter>
  </React.StrictMode>
);

const privateStaffRoute =
  /^\/(?:staff|admin)(?:\/|$)/.test(window.location.pathname);

const prerendered=container.querySelector("[data-app]");
// An SPA fallback may contain HTML for another route. Hydrate only matching HTML.
const matchingPrerender=prerendered?.getAttribute("data-app-path") === window.location.pathname;
if (!privateStaffRoute && matchingPrerender) {
  hydrateRoot(container, application);
} else {
  container.replaceChildren();
  createRoot(container).render(application);
}
