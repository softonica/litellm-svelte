# LiteLLM Svelte

Custom frontend dashboard for a LiteLLM proxy. This repository is **frontend only**: it contains the SvelteKit app and its Cloudflare deployment configuration. Proxy configuration, Docker services, databases, credentials, and upstream LiteLLM source are managed outside this repository.

## Stack

- SvelteKit 3 + Svelte 5 (runes)
- TypeScript
- Tailwind CSS 4
- Cloudflare Workers static assets (`wrangler.jsonc`)

## Commands

```bash
npm install
npm run check       # Svelte checks
npm run build       # production build into ./build
npm run deploy      # build + Wrangler deploy
npm run preview -- --port 7072 --host 127.0.0.1
```

## Structure

```text
src/
  components/       # UI components, modals, tables, charts
  lib/              # API client, shared state, model helpers
  routes/           # SvelteKit pages
static/             # static assets
wrangler.jsonc      # Cloudflare Worker/assets configuration
```

## Security

- Never commit `.env`, API keys, tokens, passwords, or connection strings.
- The app stores the proxy connection in browser storage; do not move credentials into source files.
- `wrangler.jsonc` must remain secret-free.
