import { dev } from "$app/env";

class PwaStore {
  offline = $state(false);
  updateReady = $state(false);
  registration: ServiceWorkerRegistration | null = null;
}

export const pwa = new PwaStore();

let reloadOnControllerChange = false;
let lastUpdateCheck = 0;

export async function checkForPwaUpdate(): Promise<void> {
  if (typeof window === "undefined" || dev || !("serviceWorker" in navigator)) return;
  const now = Date.now();
  if (now - lastUpdateCheck < 60_000) return;
  lastUpdateCheck = now;
  try {
    const registration = pwa.registration ?? (await navigator.serviceWorker.getRegistration());
    if (registration) await registration.update();
  } catch { /* offline or registration unavailable */ }
}

export function initPwa(): () => void {
  if (typeof window === "undefined") return () => {};

  pwa.offline = !navigator.onLine;
  const controller = new AbortController();
  const { signal } = controller;

  const onOnline = () => { pwa.offline = false; };
  const onOffline = () => { pwa.offline = true; };
  window.addEventListener("online", onOnline, { signal });
  window.addEventListener("offline", onOffline, { signal });

  const onVisibility = () => {
    if (document.visibilityState === "visible") void checkForPwaUpdate();
  };
  const onFocus = () => { void checkForPwaUpdate(); };
  document.addEventListener("visibilitychange", onVisibility, { signal });
  window.addEventListener("focus", onFocus, { signal });

  if (!dev && "serviceWorker" in navigator) {
    const onControllerChange = () => {
      if (!reloadOnControllerChange) return;
      reloadOnControllerChange = false;
      location.reload();
    };
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange, { signal });

    const watchWorker = (worker: ServiceWorker | null) => {
      if (!worker) return;
      const onState = () => {
        if (worker.state === "installed" && navigator.serviceWorker.controller) pwa.updateReady = true;
      };
      worker.addEventListener("statechange", onState, { signal });
      onState();
    };

    let disposed = false;
    signal.addEventListener("abort", () => { disposed = true; });
    navigator.serviceWorker.ready.then((registration) => {
      if (disposed) return;
      pwa.registration = registration;
      if (registration.waiting && navigator.serviceWorker.controller) pwa.updateReady = true;
      watchWorker(registration.installing);
      registration.addEventListener("updatefound", () => {
        watchWorker(registration.installing);
      }, { signal });
    }).catch(() => undefined);
  }

  return () => controller.abort();
}

export function applyUpdate(): void {
  const waiting = pwa.registration?.waiting;
  if (!waiting) {
    reloadOnControllerChange = false;
    location.reload();
    return;
  }
  reloadOnControllerChange = true;
  waiting.postMessage({ type: "SKIP_WAITING" });
}
