# Content dashboard

A private page for managing the site's articles and notes. It is a separate Cloudflare Worker, so none of it ends up in the public site. GitHub holds all content; there is no database.

So far it is read only: it lists every article and note, shows problems that would fail the site build, and previews each one with the site's own rules and components.

## Run it locally

```bash
npm ci                 # in the repository root
cd dashboard
npm ci
npm run dev            # http://localhost:4000
```

This runs the real Worker, but `dev/fakes.mjs` stands in for GitHub and Cloudflare Access. It shows the files in your checkout and needs no accounts.

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs the dashboard and rebuilds after each change |
| `npm test` | Tests sign-in checks and GitHub access |
| `npm run typecheck` | Checks types |
| `npm run build` | Builds the pages into `dist/` |

## How it works

- `worker/access.ts` checks Cloudflare Access's signed token on every request, including pages and scripts, and allows one email address. Missing settings mean nobody gets in.
- `worker/github.ts` reads content through a GitHub App, with a one-hour token limited to reading this repository.
- `src/entries.ts` validates and renders in the browser with `scripts/content/core.mjs`, the same rules as the site build.
- `src/preview.tsx` shows the result in a sandboxed frame. Articles can contain HTML, and the sandbox keeps it away from the dashboard and your sign-in.
- React, marked, cheerio, yaml and tailwindcss need the same versions here as in the root `package.json`, or the preview could differ from the site.

## Going online

Not set up yet. `wrangler.toml` lists the settings and secrets the Worker needs.
