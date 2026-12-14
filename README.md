# Log Pose

The social and data ecosystem for the ONE PIECE Trading Card Game — documented populations
for every championship prize card, the top hits of every main set, and the
iconic promos, each sourced to Bandai's own event pages.

Live at **https://logpose.cards**

## How it works

A static site. No build step, no dependencies, no server.

- `public/index.html` — the site: markup, styles and app logic
- `public/assets/data.*.js` — the card catalog, loaded by the home page and cached immutably. `tools/build_pages.py` renames it when the contents change
- `public/assets/card-slugs.js` — card id to `/card/<slug>/` permalinks, written by the page build
- `public/img/` — every card scan and page image
- `tools/artists.json` — the illustrator credit for each card: the illustrator Limitless TCG lists for the exact printing (matched by image), and Eiichiro Oda where Bandai's official card list files the artwork under Illustration Type: Comic. `tools/apply_artists.py` writes it into the catalog and builds the Illustrators section; a card with no credit shows no illustrator
- `tools/tcgplayer.json` — the TCGplayer product id for each card (matched by card number, image and product name; unmatched cards are listed there with the reason). `tools/apply_tcgplayer.py` writes it into the catalog; the card view and card pages show it as a linked TCGplayer ID
- `public/404.html` — a copy of the page, so mistyped URLs land on the site
- `public/_headers` — Cloudflare caching rules
- `public/robots.txt`, `public/sitemap.xml` — search engine basics
- `public/favicon.svg`, `public/apple-touch-icon.png`, `public/og-v4.png` — icons and social preview

## Deploying

Connected to Cloudflare. Pushing to `main` deploys automatically.

The site lives in `public/` and `wrangler.jsonc` points there. Keeping it out
of the repo root is deliberate: Cloudflare caps a single asset at 25 MiB, and
publishing from the root would try to upload `.git` along with the site.

## Unofficial fan project

Not affiliated with, endorsed by, or connected to Bandai, Shueisha, Toei
Animation or Eiichiro Oda. All card images and artwork belong to their
respective owners. See the About / Disclaimer page on the site.
