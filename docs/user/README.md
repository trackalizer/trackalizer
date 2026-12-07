# User documentation

The user guide, built with [VitePress](https://vitepress.dev/) and published at
https://docs.trackalizer.de. German pages sit at the root, English ones under `en/` with the same file
names; change both together and add new pages to the sidebars in `.vitepress/config.mts`.

Every page has a `description` in its front matter (at most about 160 characters): it is the
meta description and the text of link previews (Open Graph, Twitter card). A page without one falls
back to the first sentences of its first paragraph.
The build also writes `sitemap.xml` (every page); `public/robots.txt` allows everything and names it.
For language models, `vitepress-plugin-llms` writes `llms.txt` (an index), `llms-full.txt` (the whole
guide in one file) and a Markdown copy next to every page, from the English pages only. After the
build, `config.mts` turns the copies' relative links into absolute links to the other copies.
Every page also carries schema.org data (JSON-LD, built in `.vitepress/config.mts`): the home
pages a WebSite about the software, every other page a TechArticle with a breadcrumb.

This folder is its own pnpm workspace (own `pnpm-workspace.yaml` and lockfile), so the docs tool
stays out of the app's dependencies and Docker image.

```bash
cd docs/user
pnpm install
pnpm dev               # preview on http://localhost:5173/
pnpm build             # static site in dist/ (not committed)
pnpm run publish       # build and copy into ../trackalizer-website/docs/
```

After `pnpm run publish`, check and commit the result in the website repository; its push to
`main` takes it live. There, `docs/` sits next to `public/`: Plesk deploys the repository to
`httpdocs`, and the subdomain docs.trackalizer.de has `httpdocs/docs` as its document root.
`DOCS_BASE` sets the path the site is served under (default `/`).

Write for users, not developers: what a feature does and where to find it, with the UI labels as
the app shows them (`apps/web/src/i18n`, `apps/mobile/src/i18n`).

## Screenshots

Screenshots come from the demo instance only, never from real data. `scripts/shots.mjs` signs in
to it and takes every image in German and English, light and dark, as
`public/shots/<name>-<lang>-<theme>.webp`; their display sizes go to `.vitepress/theme/shots.json`.
In a page, `<Shot name="nutrition-day" alt="…" />` shows the one matching the page's language and
colour scheme (only that one is loaded; a click opens it full size).

```bash
# in the repository root: build the web client and seed a fresh demo database
pnpm --filter ./apps/web build
cd apps/server && node scripts/seed-demo.ts /tmp/demo.db
PORT=3120 PUBLIC_URL=http://localhost:3120 DATABASE_PATH=/tmp/demo.db node src/index.ts
# in docs/user, while it runs
PLAYWRIGHT=<playwright-core folder> node scripts/shots.mjs http://localhost:3120 [name …]
```

A new image is an entry in the `shots` list of the script: the page to open, optional clicks, and
the card or area to cut out. Take shots from parts of a page rather than the whole window; the
window is 760 px wide, about the text column, so the text in them stays readable. The demo data are
relative to the day of seeding, so retake all images together after reseeding.
