# Writing articles and notes

Every article and note on the site is a Markdown file in this folder. The site data is built from these files.

- Articles: `content/articles/<slug>.md`, shown at `/article/<slug>/`
- Notes: `content/notes/<slug>.md`, shown at `/note/<slug>/`

## Add an article or note

1. Create the file. Its name is the slug, for example `content/articles/my-first-post.md`.
2. Paste this at the top and fill it in:

   ```yaml
   ---
   title: "My First Post"
   slug: my-first-post
   type: article
   date: "2026-12-31"
   description: "One or two sentences for the listing page."
   tags: ["Docker", "Beginner"]
   image:
     name: images/icons/docker.png
     alt: "Docker logo"
   ---
   ```

3. Write the content below it.
4. Run `npm run dev` to preview it. If the server is already running, run `npm run content:generate` in another terminal after each edit.
5. Commit the file and open a pull request.

## Frontmatter

All fields are required, except `style`. Unknown fields are rejected.

| Field | Rule |
| --- | --- |
| `title` | Text |
| `slug` | Same as the filename. Lowercase letters and numbers, separated by single `-` or `_` |
| `type` | `article` in `articles/`, `note` in `notes/` |
| `date` | `"YYYY-MM-DD"` or `"Month D, YYYY"`, in quotes |
| `description` | Text |
| `tags` | At least one |
| `image` | `name` is a path inside `public/assets/` (case-sensitive), normally one of the icons in `images/icons/`. `alt` is its text description |
| `style` | Leave it out. `plain` turns off the standard styling and is only for older entries |

A slug can only be used once across both folders. Entries are listed newest first.

## Content

- `##`, `###` and `####` each start a new section and look the same. The heading is shown as plain text, so skip bold and links in it. Use `#####` for a smaller heading inside a section.
- Name the language after the opening code fence, for example ` ```bash `.
- Images go in `public/assets/images/articles/` or `notes/` and are written as `![Description](/assets/images/articles/example.png)`. A following line in `*italics*`, after a blank line, becomes the caption.
- Write placeholders such as `<container-name>` inside backticks, or browsers will hide them.
- For an image carousel:

  ```markdown
  :::carousel
  ![First](/assets/images/articles/one.png)
  *Caption*
  ![Second](/assets/images/articles/two.png)
  :::
  ```

- For a YouTube video, with an optional title that is shown below it:

  ```markdown
  :::youtube
  https://youtu.be/6S4LCPI9wk4
  *Fewer Rules in Parenting? | Doug Wilson*
  :::
  ```

  Write `:::youtube thumbnail` to show only the video's picture, which opens YouTube. A link with a time, such as `?t=90`, starts there.

## Commands

| Command | What it does |
| --- | --- |
| `npm run content:check` | Checks every file and names the ones with problems |
| `npm run content:generate` | Checks, then writes `src/data/generated/articles.ts`. Runs automatically before `dev` and every build |
| `npm run content:test` | Tests the pipeline |

Don't edit `src/data/generated/articles.ts`: it is replaced on every build and isn't committed.

## Where the rules live

- `scripts/content/core.mjs`: parsing, validation and rendering. It has no file access, so the build, CI and the dashboard can all use it.
- `scripts/content/lib.mjs`: loads the files from disk.
- `scripts/content/edit.mjs`: creates entries, and changes only the edited lines of existing ones.
