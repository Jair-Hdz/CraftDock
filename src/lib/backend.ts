import { invoke } from "@tauri-apps/api/core";

let resolvedHttpBase = "";
let resolvedWsBase = "";
let initPromise: Promise<void> | null = null;

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function ensureBackendReady(): Promise<void> {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    if (!isTauriRuntime()) {
      resolvedHttpBase = "";
      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      resolvedWsBase = `${proto}//${window.location.host}`;
      return;
    }

    try {
      const port = await invoke<number>("get_backend_port");
      const safePort = Number.isInteger(port) && port > 0 ? port : 3847;
      resolvedHttpBase = `http://127.0.0.1:${safePort}`;
      resolvedWsBase = `ws://127.0.0.1:${safePort}`;
    } catch {
      resolvedHttpBase = "http://127.0.0.1:3847";
      resolvedWsBase = "ws://127.0.0.1:3847";
    }
  })();

  return initPromise;
}

export function getApiUrl(path: string): string {
  if (!path.startsWith("/")) return path;
  return `${resolvedHttpBase}${path}`;
}

export function getWsUrl(): string {
  if (resolvedWsBase) return `${resolvedWsBase}/ws`;
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}/ws`;
}

export async function triggerTauriSafeExit(): Promise<void> {
  await invoke("safe_shutdown_and_exit");
}
