import React from "react";
import ReactDOM from "react-dom/client";
import { openUrl } from "@tauri-apps/plugin-opener";
import { App } from "./App";
import { ensureBackendReady, isTauriRuntime } from "./lib/backend";
import "./index.css";

if (isTauriRuntime()) {
  document.addEventListener("click", (event) => {
    const target = event.target as HTMLElement | null;
    const anchor = target?.closest("a[href]") as HTMLAnchorElement | null;
    if (!anchor) return;
    const href = anchor.getAttribute("href");
    if (!href) return;
    if (anchor.target === "_blank" && /^https?:\/\//i.test(href)) {
      event.preventDefault();
      void openUrl(href);
    }
  });
}

async function bootstrap() {
  await ensureBackendReady();
  ReactDOM.createRoot(document.getElementById("root")!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}

void bootstrap();
