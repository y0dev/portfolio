# Content dashboard

A private page for managing the site's articles and notes. It runs on your own NAS or as a separate Cloudflare Worker, so none of it ends up in the public site. GitHub holds all content; there is no database.

It lists every article and note, shows problems that would fail the site build, and edits entries next to a live preview made with the site's own rules and components. Saving creates a draft on GitHub. From there you open a pull request, follow its checks, and see when the entry is live. You review and merge on GitHub.

## Run it locally

```bash
npm ci                 # in the repository root
cd dashboard
npm ci
npm run dev            # http://localhost:4000
```

This runs the real Worker, but `dev/fakes.mjs` stands in for GitHub and Cloudflare Access. It starts from the latest commit of your checkout and needs no accounts. Drafts go into a temporary repository and are gone when you stop it, so you can try anything. Checks pass after a few seconds, and the pull request link opens a stand-in page with a Merge button.

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs the dashboard and rebuilds after each change |
| `npm test` | Tests sign-in, drafts, conflicts, uploads and publishing |
| `npm run typecheck` | Checks types |
| `npm run build` | Builds the pages into `dist/` |
| `npm run build:server` | Bundles the program for a NAS into `dist-server/` |

## How it works

- `worker/app.ts` answers every request, after a sign-in check that differs per version: `worker/index.ts` adds Cloudflare Access, and `server/` adds a password.
- `worker/access.ts` checks Cloudflare Access's signed token on every request, including pages and scripts, and allows one email address. Missing settings mean nobody gets in.
- `server/sign-in.ts` checks the password and signs a cookie that lasts 7 days. The signature depends on the password and the GitHub key, so nothing is stored and a rebuild keeps you signed in. Changing either one signs out every browser. It allows five attempts a minute.
- `worker/github.ts` reads and saves content through a GitHub App, with one-hour tokens for this repository only. Reading uses a token that can't write, and opening a pull request uses one that can't change files.
- `worker/reviews.ts` finds an entry's pull request and reports its checks, Cloudflare's preview address and the release after merging.
- `worker/images.ts` accepts PNG, JPEG, WebP and GIF up to 2 MB, judged by the file's contents.
- `src/entries.ts` checks and renders in the browser with `scripts/content/core.mjs`, the same rules as the site build.
- `src/preview.tsx` shows the result in a sandboxed frame. Articles can contain HTML, and the sandbox keeps it away from the dashboard and your sign-in.
- React, marked, cheerio, yaml and tailwindcss need the same versions here as in the root `package.json`, or the preview could differ from the site.

## Drafts

- Each entry's draft is a branch such as `content/notes/my-note`. The Worker never writes to any other branch.
- The repository is public, so drafts are too, including their images.
- A save changes only the edited values and leaves the rest of the file as it was. Saving without edits commits nothing.
- If the draft or the published file changed on GitHub since you opened it, nothing is overwritten. The dashboard shows the differences and lets you choose.
- The writing reminder above the text is in `src/WritingGuide.tsx`. It stays open or closed as you left it, and is never part of the text.
- **Insert video** adds a YouTube video to the text, as a player or as a thumbnail that links to it. The preview shows a still picture of the player.
- The main image of an entry is an icon: the dashboard offers only what is in `public/assets/images/icons/`, and puts uploaded icons there. Images for the text go to `public/assets/images/<folder>/<slug>/`. JPEG photos are drawn again before upload, which removes hidden data such as location and limits them to 2000 pixels.
- **Delete draft** or **Discard draft** deletes its branch, which also closes its pull request. The dashboard warns first, and refuses if the draft changed since you opened it.

## Publishing

1. **Open pull request** becomes available once the draft is saved and has no problems left. The Worker repeats the site's check on the draft stored on GitHub, then opens a pull request into `master`.
2. The dashboard shows the checks and, once Cloudflare has built it, a preview on the site. Saving more changes updates the same pull request.
3. Merge it on GitHub. The dashboard has no way to merge.
4. Cloudflare then deploys `master`, and the dashboard says when that has finished. The new version can take another minute to show up everywhere.

- Merge commits, squash merges and deleted branches all work. The next edit starts from the published version.
- To withdraw an entry, close its pull request on GitHub. The draft stays.
- **Delete article** or **Delete note** opens a pull request that deletes the published file, on the same kind of branch as a draft. The page stays online until you merge it, and **Keep this article** cancels it. A draft has to be discarded first. Images stay in the repository, because other entries may use them.
- `worker/reviews.ts` looks for the checks named `build` and `Workers Builds: portfolio`. Change them there if you rename either.

## Changing the type

**Type** in the form turns an article into a note, or back. Since the type is the folder, this makes a draft in the other folder. For a published entry, that draft also deletes the old file, so merging its pull request moves the page from `/article/<slug>/` to `/note/<slug>/`. Links to the old address stop working. Until then, nothing changes on the site.

## Changing the address

**Change address** renames a draft that was never published, in the form under the title. It makes a draft with the new name, then deletes the old one. Published entries keep their address, because other sites may link to them. The title can always be changed.

## Setting it up for real

Choose one:

- **[On your NAS](nas/README.md):** reached through an SSH tunnel, with a password. No public address and no payment details.
- **[On Cloudflare](SETUP.md):** reached from any browser, with your Cloudflare login.

Both need the same GitHub App.
