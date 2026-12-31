# Full PWA Support

Date: 2026-12-31
Status: proposed

## Intent

Make the dashboard installable as a standalone app and keep its app shell usable when the network is down. The dashboard remains a live client for a separately hosted LiteLLM proxy: no proxy data is cached, and offline mode never pretends data is fresh.

## Goals

- Installable on Chrome/Edge/Android and addable to the iOS home screen.
- App shell and static assets load offline; navigation between pages works offline.
- A new deployment is picked up with a visible “reload to update” prompt, never a silent reload.
- An offline banner makes stale/live state obvious.
- No API, credential, or dashboard-data caching.
- Standalone layout respects iOS safe areas.
- Lighthouse installability checks pass.

## Non-goals

- Offline dashboard data, last-known snapshots, or background sync.
- Push notifications.
- Custom in-app install button; installation stays in the browser/OS UI.
- Backend, proxy CORS, auth, or Cloudflare API changes.
- Auto-update that reloads without user action.

## Constraints

- `@sveltejs/adapter-static` SPA with `fallback: "index.html"`, deployed as Cloudflare Workers static assets.
- SvelteKit 3 built-in service worker (`src/service-worker.ts`), Vite 8, no new runtime dependencies.
- Service worker is produced only in production builds.
- Brand colors stay `#0b0c10` / `#1f2833` / `#66fcf1`; reuse the existing `.logo-mark` identity.
- The app is served from the domain root; SW scope is `/`.

## Approaches

1. **SvelteKit built-in service worker + static manifest** — `$app/manifest` supplies the immutable/asset lists and `$app/env` supplies a per-build version; adapter-static already generates the SPA shell. No dependency, correct hashed-asset precache.
2. **`vite-plugin-pwa` / Workbox** — mature, but adds a dependency and a second registration/update model on top of SvelteKit's built-in support. Useful for complex runtime caching; unnecessary for an app-shell-only PWA.
3. **Hand-written `static/sw.js`** — no build integration; the precache list must track hashed filenames manually, so it silently breaks after deploys.

Chosen: **1**.

## Design

### Manifest and metadata

`static/manifest.webmanifest`:

```json
{
  "name": "LiteLLM Gateway Console",
  "short_name": "LiteLLM",
  "description": "A compact, responsive LiteLLM gateway dashboard for usage, logs, models, virtual keys and budgets.",
  "start_url": "/",
  "scope": "/",
  "display": "standalone",
  "orientation": "any",
  "background_color": "#0b0c10",
  "theme_color": "#0b0c10",
  "icons": [
    { "src": "/icons/icon-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any" },
    { "src": "/icons/icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any" },
    { "src": "/icons/maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" }
  ]
}
```

`src/app.html` adds:

- `<link rel="manifest" href="/manifest.webmanifest" />`
- `<link rel="icon" href="/favicon.svg" type="image/svg+xml" />`
- `<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />`
- `apple-mobile-web-app-capable`, `apple-mobile-web-app-status-bar-style` (`black`), `apple-mobile-web-app-title` (`LiteLLM`).

The existing `theme-color` and `viewport-fit=cover` stay.

Brand mark: `#2681ff` rounded square with the `#ffff00` five-bar waveform glyph. `favicon.svg` is hand-optimized to ~463 bytes using one rounded background rect and five rounded bar rects. The maskable/Apple variants use a full-bleed `#2681ff` background with the glyph inside the safe zone. The app logo (`.logo-mark`) uses the same `favicon.svg`. Committed files: `favicon.svg`, `icon-192.png`, `icon-512.png`, `maskable-512.png`, `apple-touch-icon.png`. No icon build step.

### Service worker

`src/service-worker.ts`:

- Imports `self` from `$app/service-worker`, `version` from `$app/env`, `immutable` and `assets` from `$app/manifest`.
- `CACHE = \`litellm-shell-${version}\``.
- `ASSETS` = immutable build paths + static assets, resolved with `$app/paths`.
- `install`: open cache, `addAll([...ASSETS, "/"])` (the shell). Do **not** call `skipWaiting()`.
- `activate`: delete every cache not named `CACHE`; `self.clients.claim()`.
- `message`: on `{ type: "SKIP_WAITING" }`, `self.skipWaiting()`.
- `fetch`, GET and same-origin only:
  - asset path in `ASSETS` → cache-first, network fallback.
  - `request.mode === "navigate"` → network-first; on failure return `cache.match("/")`.
  - everything else → plain `fetch` passthrough, no cache write.
- Never cache cross-origin requests, POST/PUT/DELETE, `/v1/*`, or proxy responses. Dashboard data stays live-only.

`_headers` additions:

```text
/service-worker.js
  Cache-Control: no-cache

/manifest.webmanifest
  Cache-Control: public, max-age=3600

/icons/*
  Cache-Control: public, max-age=31536000, immutable
```

### Update flow

SvelteKit's default production registration stays enabled. `src/components/PwaStatus.svelte`:

- On mount, await `navigator.serviceWorker.ready`.
- If `registration.waiting` exists, or `updatefound` reaches `installed` while a controller exists, show a bottom banner: “Versi baru tersedia” with `Muat ulang` and `Nanti`.
- Reload: `registration.waiting.postMessage({ type: "SKIP_WAITING" })`; on `controllerchange`, `location.reload()` once.
- Dismiss only hides the banner for this session; the waiting worker remains until the next reload.
- Registered once in `src/routes/+layout.svelte`, inside the connected shell and outside it, so the prompt also appears on the connect screen.

### Offline state

`PwaStatus` also listens to `window` `online`/`offline`:

- Offline: compact fixed pill at the bottom-left, above `env(safe-area-inset-bottom)`: “Offline · data live tidak tersedia.” It stays visible until the connection returns.
- Back online: pill disappears; no automatic data refresh (existing refresh/auto-refresh rules stay).
- No fake “last updated” values; the existing connection and partial-error UI continues to report real failures.
- The update banner sits top-right below the header, so it never overlaps the offline pill or the toast stack.

### Safe areas

The iOS status bar uses `black`, so the header starts below it; no top inset is needed. The footer gets `padding-bottom: calc(1rem + env(safe-area-inset-bottom))`, and the offline pill, update banner, and existing toasts include the bottom inset. Values are zero in a normal browser. `MobileTabs` remains sticky below the header.

## Verification

- `npm run check` → 0 errors, 0 warnings; `npm run build` → exit 0.
- Production preview: manifest is fetched, both icon sizes resolve, SW registers and reaches `activated`.
- Playwright: set offline, reload, app shell renders, `/logs` navigation still renders, offline banner visible.
- Cache Storage contains only `/_app/immutable/*`, static assets, and `/`; no proxy/API URLs.
- Rebuild and confirm a new SW reaches `waiting` and the update banner appears; reload activates it.
- Lighthouse: installable, no manifest/icon/SW errors.
- Deploy only after review.

## Risks

- A waiting worker can delay UI updates until the user reloads; the banner makes that visible.
- Precaching the full shell adds a few hundred KB to install; acceptable for a dashboard.
- Cloudflare must serve `service-worker.js` and the manifest without SPA-fallback rewriting; verify both return the expected content types after deploy.
- Cached shells are versioned per build; a broken release cannot be fixed by editing only static HTML, a new deploy is required.
