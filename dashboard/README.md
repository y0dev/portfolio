# Content dashboard

A private page for managing the site's articles and notes. It is a separate Cloudflare Worker, so none of it ends up in the public site. GitHub holds all content; there is no database.

It lists every article and note, shows problems that would fail the site build, and edits entries next to a live preview made with the site's own rules and components. Saving creates a draft on GitHub. Opening a pull request from the dashboard comes next; until then, open it on GitHub from the draft's branch.

## Run it locally

```bash
npm ci                 # in the repository root
cd dashboard
npm ci
npm run dev            # http://localhost:4000
```

This runs the real Worker, but `dev/fakes.mjs` stands in for GitHub and Cloudflare Access. It starts from the latest commit of your checkout and needs no accounts. Drafts go into a temporary repository and are gone when you stop it, so you can try anything.

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs the dashboard and rebuilds after each change |
| `npm test` | Tests sign-in, drafts, conflicts and uploads |
| `npm run typecheck` | Checks types |
| `npm run build` | Builds the pages into `dist/` |

## How it works

- `worker/access.ts` checks Cloudflare Access's signed token on every request, including pages and scripts, and allows one email address. Missing settings mean nobody gets in.
- `worker/github.ts` reads and saves content through a GitHub App, with one-hour tokens for this repository only. Reading uses a token that can't write.
- `worker/images.ts` accepts PNG, JPEG, WebP and GIF up to 2 MB, judged by the file's contents.
- `src/entries.ts` checks and renders in the browser with `scripts/content/core.mjs`, the same rules as the site build.
- `src/preview.tsx` shows the result in a sandboxed frame. Articles can contain HTML, and the sandbox keeps it away from the dashboard and your sign-in.
- React, marked, cheerio, yaml and tailwindcss need the same versions here as in the root `package.json`, or the preview could differ from the site.

## Drafts

- Each entry's draft is a branch such as `content/notes/my-note`. The Worker never writes to any other branch.
- The repository is public, so drafts are too, including their images.
- A save changes only the edited values and leaves the rest of the file as it was. Saving without edits commits nothing.
- If the draft or the published file changed on GitHub since you opened it, nothing is overwritten. The dashboard shows the differences and lets you choose.
- New images go to `public/assets/images/<folder>/<slug>/`. JPEG photos are drawn again before upload, which removes hidden data such as location and limits them to 2000 pixels.
- To delete a draft, delete its branch on GitHub.

## Going online

Not set up yet. `wrangler.toml` lists the settings and secrets the Worker needs.
