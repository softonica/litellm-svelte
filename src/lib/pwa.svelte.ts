class PwaStore {
  offline = $state(false);
  updateReady = $state(false);
  registration: ServiceWorkerRegistration | null = null;
}

export const pwa = new PwaStore();

let reloadOnControllerChange = false;

export function initPwa(): () => void {
  if (typeof window === "undefined") return () => {};

  pwa.offline = !navigator.onLine;
  const onOnline = () => { pwa.offline = false; };
  const onOffline = () => { pwa.offline = true; };
  window.addEventListener("online", onOnline);
  window.addEventListener("offline", onOffline);

  const onControllerChange = () => {
    if (reloadOnControllerChange) location.reload();
  };

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    navigator.serviceWorker.ready.then((registration) => {
      pwa.registration = registration;
      if (registration.waiting && navigator.serviceWorker.controller) pwa.updateReady = true;
      registration.addEventListener("updatefound", () => {
        const worker = registration.installing;
        if (!worker) return;
        worker.addEventListener("statechange", () => {
          if (worker.state === "installed" && navigator.serviceWorker.controller) pwa.updateReady = true;
        });
      });
    }).catch(() => undefined);
  }

  return () => {
    window.removeEventListener("online", onOnline);
    window.removeEventListener("offline", onOffline);
    if ("serviceWorker" in navigator) navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
  };
}

export function applyUpdate(): void {
  const waiting = pwa.registration?.waiting;
  if (!waiting) {
    location.reload();
    return;
  }
  reloadOnControllerChange = true;
  waiting.postMessage({ type: "SKIP_WAITING" });
}
