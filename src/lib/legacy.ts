// Reads the pages tools/build_pages.py writes into ./public and hands their
// content to Astro. The Python tools stay the source of every title,
// description, address and population; this file only takes their HTML apart
// so the new design can lay it out with real components.
import fs from "node:fs";
import path from "node:path";
import { parse, type HTMLElement } from "node-html-parser";
import { CARDS, NOT_PROMOS, popText } from "./catalog";

const ROOT = path.resolve("public");
const SKIP_DIRS = new Set(["img", "assets"]);

export type Crumb = { label: string; href?: string };
export type Meta = { key: string; attr: "name" | "property"; content: string };
export type Page = {
  path: string;
  title: string;
  description: string;
  canonical?: string;
  noindex: boolean;
  metas: Meta[];
  jsonld: string[];
  crumbs: Crumb[];
  h1: string;
  body: string;
  main: HTMLElement;
};

export type CardLite = {
  id: string;
  name: string;
  number: string;
  tier: string;
  image: string;
  slug: string;
  series: string[];
  artist?: string;
  pop: string;
  popKey: number;
};

export const SERIES: [string, string, string][] = [
  ["worlds", "World Finals", "world-finals"],
  ["nationals", "National Finals", "national-finals"],
  ["regionals", "Regionals", "regionals"],
  ["treasure", "Treasure Cup", "treasure-cup"],
  ["serials", "Serialized", "serialized"],
  ["special", "Special Tournaments", "special-tournaments"],
  ["storecs", "Store Championship", "store-championship"],
  ["mainsets", "Main Sets", "main-sets"],
  ["promos", "Iconic Promos", "iconic-promos"],
];

function walk(dir: string, out: string[]) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    if (dir === ROOT && SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (fs.existsSync(path.join(full, "index.html"))) {
      out.push("/" + path.relative(ROOT, full).split(path.sep).join("/") + "/");
    }
    walk(full, out);
  }
}

let pathCache: string[] | undefined;
/** Every page address the Python tools wrote, such as "/card/kaido-st04-003/". */
export function allPaths(): string[] {
  if (!pathCache) {
    pathCache = [];
    walk(ROOT, pathCache);
    pathCache.sort();
  }
  return pathCache;
}

const text = (el: HTMLElement | null | undefined) => (el ? el.text.replace(/\s+/g, " ").trim() : "");

function readFile(p: string) {
  const file = p === "/404/" ? path.join(ROOT, "404.html") : path.join(ROOT, p, "index.html");
  return fs.readFileSync(file, "utf8");
}

const pageCache = new Map<string, Page>();
export function readPage(p: string): Page {
  const hit = pageCache.get(p);
  if (hit) return hit;
  const doc = parse(readFile(p), { comment: false });
  const head = doc.querySelector("head")!;
  const metas: Meta[] = [];
  for (const m of head.querySelectorAll("meta")) {
    const prop = m.getAttribute("property");
    const name = m.getAttribute("name");
    const content = m.getAttribute("content") ?? "";
    if (prop && prop.startsWith("og:")) metas.push({ key: prop, attr: "property", content });
    else if (name && name.startsWith("twitter:")) metas.push({ key: name, attr: "name", content });
  }
  const robots = head.querySelector('meta[name="robots"]')?.getAttribute("content") ?? "";
  const main = doc.querySelector("main")!;
  main.querySelector("footer")?.remove();

  const crumbs: Crumb[] = [];
  const nav = main.querySelector("nav.crumb");
  if (nav) {
    for (const node of nav.childNodes) {
      const el = node as HTMLElement;
      if (el.tagName === "A") crumbs.push({ label: text(el), href: el.getAttribute("href") });
      else {
        const label = node.text.replace(/›/g, "").replace(/\s+/g, " ").trim();
        if (label) crumbs.push({ label });
      }
    }
    nav.remove();
  }
  const h1el = main.querySelector("h1");
  const h1 = text(h1el);

  const page: Page = {
    path: p,
    title: text(head.querySelector("title")),
    description: head.querySelector('meta[name="description"]')?.getAttribute("content") ?? "",
    canonical: head.querySelector('link[rel="canonical"]')?.getAttribute("href"),
    noindex: /noindex/.test(robots),
    metas,
    jsonld: head.querySelectorAll('script[type="application/ld+json"]').map((s) => s.innerHTML),
    crumbs,
    h1,
    body: "",
    main,
  };
  pageCache.set(p, page);
  return page;
}

/** The page's content with its heading taken out, for pages laid out as prose. */
export function proseBody(page: Page): string {
  const main = parse(page.main.outerHTML).querySelector("main")!;
  main.querySelector("h1")?.remove();
  // The old pages linked into the single-page app ("Browse in the dex"). That app is gone.
  for (const cta of main.querySelectorAll("a.cta")) {
    if ((cta.getAttribute("href") ?? "").startsWith("/#")) (cta.parentNode.tagName === "P" ? cta.parentNode : cta).remove();
  }
  const slugImage = slugImages();
  // Give each table row that names a card a small picture of it.
  for (const table of main.querySelectorAll("table")) {
    let any = false;
    for (const row of table.querySelectorAll("tbody tr")) {
      const link = row.querySelector("td a");
      const m = link?.getAttribute("href")?.match(/^\/card\/([^/]+)\/$/);
      const img = m && slugImage.get(m[1]);
      if (link && img) {
        link.insertAdjacentHTML("afterbegin", `<img class="thumb" src="/${img}" alt="" loading="lazy" width="30" height="42">`);
        any = true;
      }
    }
    if (any) table.classList.add("has-thumbs");
    table.insertAdjacentHTML("beforebegin", '<div class="table-wrap"></div>');
    const wrap = table.previousElementSibling!;
    table.remove();
    wrap.appendChild(table);
  }
  return main.innerHTML;
}

// ---- the card index --------------------------------------------------------

// Ranks by the number shown on the tile, so the home page and the all-cards
// list order cards by what a visitor reads there.
function popKeyOf(pop: string): number {
  const m = pop.replace(/,/g, "").match(/\d+/);
  return m ? Number(m[0]) : Number.POSITIVE_INFINITY;
}

let liteCache: CardLite[] | undefined;
/** Every card with a page of its own, with the population printed on that page. */
export function allCards(): CardLite[] {
  if (liteCache) return liteCache;
  const index = JSON.parse(fs.readFileSync(path.join(ROOT, "assets", "cards-index.json"), "utf8")) as Record<
    string,
    { n: string; no: string; p: string; i: string; s: string; t?: string[]; a?: string }
  >;
  liteCache = [];
  for (const [id, c] of Object.entries(index)) {
    if (!c.s) continue;
    // Populations are counted from the catalog as of this build, the way the
    // live site counts them, so a season in progress shows its current total.
    const card = CARDS[id];
    if (!card) continue;
    const pop = popText(card);
    liteCache.push({
      id,
      name: c.n,
      number: c.no,
      tier: c.p,
      image: c.i,
      slug: c.s,
      series: (c.t ?? []).filter((t) => !(t === "promos" && NOT_PROMOS.has(id))),
      artist: c.a,
      pop,
      popKey: popKeyOf(pop),
    });
  }
  return liteCache;
}

export const byRarity = (a: CardLite, b: CardLite) =>
  a.popKey - b.popKey || a.name.localeCompare(b.name) || a.number.localeCompare(b.number);

let slugImageCache: Map<string, string> | undefined;
function slugImages() {
  if (!slugImageCache) slugImageCache = new Map(allCards().filter((c) => c.image).map((c) => [c.slug, c.image]));
  return slugImageCache;
}

let slugCardCache: Map<string, CardLite> | undefined;
export function cardBySlug(slug: string) {
  if (!slugCardCache) slugCardCache = new Map(allCards().map((c) => [c.slug, c]));
  return slugCardCache.get(slug);
}

// ---- one card page, taken apart ---------------------------------------------

export type RelatedCard = { href: string; image?: string; sheet: boolean; name: string; meta: string };
export type CardPage = {
  id: string;
  name: string;
  number: string;
  sub: string;
  image?: { src: string; alt: string; sheet: boolean };
  pop: string;
  popLabel: string;
  lore: string[];
  details: [string, string][];
  artistHtml: string;
  dist: [string, string, string][];
  gaps: { title: string; text: string }[];
  sources: { href: string; label: string }[];
  relatedLinks: { href: string; label: string }[];
  groups: { label: string; cards: RelatedCard[] }[];
};

export function readCard(page: Page): CardPage {
  const main = page.main;
  const hero = main.querySelector(".hero");
  const img = hero?.querySelector("img");
  const [name, number] = page.h1.split(" · ");
  const popEl = main.querySelector(".pop");
  const popLabel = text(popEl?.querySelector("small"));
  popEl?.querySelector("small")?.remove();

  const card: CardPage = {
    id: main.querySelector(".lp-actions")?.getAttribute("data-card") ?? "",
    name: name ?? page.h1,
    number: number ?? "",
    sub: text(hero?.querySelector(".sub")),
    image: img
      ? { src: img.getAttribute("src") ?? "", alt: img.getAttribute("alt") ?? "", sheet: img.classList.contains("sheet") }
      : undefined,
    pop: text(popEl),
    popLabel,
    lore: [],
    details: [],
    artistHtml: "",
    dist: [],
    gaps: [],
    sources: [],
    relatedLinks: [],
    groups: [],
  };

  let section = "";
  let groupLabel = "";
  for (const node of main.childNodes) {
    const el = node as HTMLElement;
    if (!el.tagName) continue;
    const tag = el.tagName;
    if (tag === "H2") {
      section = text(el);
      continue;
    }
    if (!section) {
      if (tag === "P" && !el.classList.contains("sub")) card.lore.push(text(el));
      continue;
    }
    if (section === "Card details" && tag === "DL") {
      const dts = el.querySelectorAll("dt");
      const dds = el.querySelectorAll("dd");
      dts.forEach((dt, i) => card.details.push([text(dt), text(dds[i])]));
    } else if (section === "Illustrator") {
      card.artistHtml += el.outerHTML;
    } else if (section === "Where the copies come from" && tag === "TABLE") {
      for (const row of el.querySelectorAll("tbody tr")) {
        const cells = row.querySelectorAll("td").map((c) => text(c));
        card.dist.push([cells[0] ?? "", cells[1] ?? "", cells[2] ?? ""]);
      }
    } else if (section.startsWith("What the number") && el.classList.contains("note")) {
      const title = text(el.querySelector("strong"));
      el.querySelector("strong")?.remove();
      card.gaps.push({ title, text: text(el) });
    } else if (section === "Sources" && tag === "UL") {
      for (const a of el.querySelectorAll("a")) card.sources.push({ href: a.getAttribute("href") ?? "", label: text(a) });
    } else if (section === "Related cards") {
      if (tag === "P") {
        for (const a of el.querySelectorAll("a")) card.relatedLinks.push({ href: a.getAttribute("href") ?? "", label: text(a) });
      } else if (tag === "H3") {
        groupLabel = text(el);
      } else if (tag === "UL") {
        card.groups.push({
          label: groupLabel,
          cards: el.querySelectorAll("li a").map((a) => {
            const im = a.querySelector("img");
            return {
              href: a.getAttribute("href") ?? "",
              image: im?.getAttribute("src"),
              sheet: !!im?.classList.contains("sheet"),
              name: text(a.querySelector("b")),
              meta: text(a.querySelector("span")),
            };
          }),
        });
      }
    }
  }
  return card;
}
