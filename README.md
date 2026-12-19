# Log Pose

The social and data ecosystem for the ONE PIECE Trading Card Game — documented populations
for every championship prize card, the top hits of every main set, and the
iconic promos, each sourced to Bandai's own event pages.

Live at **https://logpose.cards**

## How it works

The site is built with [Astro](https://astro.build), React, Tailwind and
[shadcn/ui](https://ui.shadcn.com) components, and ships as static pages.

The catalog and the text of every page still come from the Python tools. They
write plain HTML into `public/`; Astro reads those pages and lays them out in
the site's design. So `public/` is the content, and `dist/` (not committed) is
the site that gets deployed.

- `src/layouts/Base.astro` — the header, footer and page `<head>`
- `src/pages/index.astro` — the home page; `src/lib/home.ts` picks what it shows, and `src/components/home/` holds its parts (Marketplace and Collections there are filled in by the browser from the accounts API)
- `src/pages/cards/` — the filterable list of every card
- `src/pages/s/[slug].astro` — a section (Regionals, Main Sets, Illustrators…) with its Season, CS Set and Browse views
- `src/pages/featured/`, `src/pages/characters/`, `src/pages/citations/` — Featured, the Character Index and Citations
- `src/lib/catalog.ts` — loads the full catalog at build time and counts populations as of the build date
- `src/lib/sections.ts` — builds each section's folders; a card appears once per section, except the National Finals podium cards, which sit under every season that awarded them
- `src/pages/card/[...slug].astro` — one card: its main page, and its full data page at `/card/<slug>/data/`
- `src/pages/[...path].astro` — every other page (sets, events, tiers, characters, account, information pages)
- `src/lib/legacy.ts` — reads the pages in `public/` and takes them apart
- `src/components/ui/` — shadcn/ui components; add more with `npx shadcn@latest add <name>`
- `src/styles/global.css` — the theme (dark, monochrome) and the styles for text pages
- `static/` — links to the files in `public/` that ship unchanged (images, account scripts, `_headers`, `_redirects`)
- `public/assets/data.*.js` — the card catalog. `tools/build_pages.py` renames it when the contents change
- `public/index.html` — the previous single-page site. It no longer ships, but the tools still read the catalog's section and spotlight data from it
- `public/img/` — every card scan and page image
- `tools/artists.json` — the illustrator credit for each card: the illustrator Limitless TCG lists for the exact printing (matched by image), and Eiichiro Oda where Bandai's official card list files the artwork under Illustration Type: Comic. `tools/apply_artists.py` writes it into the catalog and builds the Illustrators section; a card with no credit shows no illustrator
- `worker/` — the accounts API (Cloudflare Worker)
- `mocks/` — the six design mocks the current look was chosen from (not deployed)

## Developing

Needs Node 22 or newer.

```bash
npm install
npm run build      # builds the site into dist/
npm run check      # confirms every page kept its title, description and address, and that no link is broken
npm run preview    # serves dist/ with the accounts API on http://localhost:8787
```

`npm run dev` starts Astro's live-reloading server, without the accounts API.

## Deploying

Connected to Cloudflare. Pushing to `main` deploys automatically: `wrangler.jsonc`
runs `npm run build` and publishes `dist/`.

Publishing a folder of its own is deliberate: Cloudflare caps a single asset at
25 MiB, and publishing from the root would try to upload `.git` along with the site.

## Unofficial fan project

Not affiliated with, endorsed by, or connected to Bandai, Shueisha, Toei
Animation or Eiichiro Oda. All card images and artwork belong to their
respective owners. See the About / Disclaimer page on the site.
