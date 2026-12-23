// Reads the pages tools/build_pages.py writes into ./public and hands their
// content to Astro. The Python tools stay the source of every title,
// description, address and population; this file only takes their HTML apart
// so the new design can lay it out with real components.
import fs from "node:fs";
import path from "node:path";
import { parse, type HTMLElement } from "node-html-parser";
import { CARDS, CARD_SLUGS, NOT_PROMOS, isExact, popText, seasonOf } from "./catalog";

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
  ["mainsets", "Main series", "main-sets"],
  ["promos", "Iconic promos", "iconic-promos"],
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

const RETIRED_SLUGS: Record<string, string> = {
  "world-finals": "worlds", "national-finals": "nationals", regionals: "regionals", "treasure-cup": "treasure", serialized: "serials", "special-tournaments": "special", "store-championship": "storecs",
};
const RETIRED_KINDS: Record<string, string> = { "main-sets": "main", "iconic-promos": "promos" };

function readFile(p: string) {
  const file = p === "/404/" ? path.join(ROOT, "404.html") : path.join(ROOT, p, "index.html");
  // The section once called Main Sets is Main Series everywhere it is shown. Addresses (main-sets) are unchanged.
  return fs.readFileSync(file, "utf8").replace(/Main Sets/gi, "Main series").replace(/Iconic Promos/g, "Iconic promos")
    // Illustrators moved from /s/illustrators/ to /illustrators/.
    .replace(/(href=["'])\/s\/illustrators\//g, "$1/illustrators/")
    // Nine sections have no page of their own any more: their links open the Cards page with the matching filter ticked.
    .replace(/href=(["'])\/s\/(world-finals|national-finals|regionals|treasure-cup|serialized|special-tournaments|store-championship|main-sets|iconic-promos)\/\1/g,
      (_m, q, slug) => `href=${q}/cards/?${RETIRED_KINDS[slug] ? "kind=" + RETIRED_KINDS[slug] : "series=" + RETIRED_SLUGS[slug]}${q}`);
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
/**
 * The page's content as HTML. With `foldAfter`, a table longer than that keeps
 * its first rows on show and puts the rest behind a "Show the other N" button.
 */
const escapeHtml = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function proseBody(page: Page, foldAfter?: number): string {
  const main = parse(page.main.outerHTML).querySelector("main")!;
  main.querySelector("h1")?.remove();
  // The old pages linked into the single-page app ("Browse in the dex"). That app is gone.
  for (const cta of main.querySelectorAll("a.cta")) {
    if ((cta.getAttribute("href") ?? "").startsWith("/#")) (cta.parentNode.tagName === "P" ? cta.parentNode : cta).remove();
  }
  const slugImage = slugImages();
  const idOfSlug = new Map(Object.entries(CARD_SLUGS).map(([id, slug]) => [slug, id]));
  // Related pages are a list of links, shown as buttons.
  // Give each table row that names a card a small picture of it.
  for (const table of main.querySelectorAll("table")) {
    let any = false;
    // On a phone there is no room for the Number and Tier columns: they fold away and
    // their text shows under the card's name instead, so the population stays in view.
    const heads = table.querySelectorAll("thead th");
    const fold = heads.map((th, i) => (/^(Number|Tier)$/.test(th.text.trim()) ? i : -1)).filter((i) => i >= 0);
    for (const row of table.querySelectorAll("tbody tr")) {
      const link = row.querySelector("td a");
      const m = link?.getAttribute("href")?.match(/^\/card\/([^/]+)\/$/);
      const img = m && slugImage.get(m[1]);
      if (link && img) {
        const cells = row.querySelectorAll("td");
        const under = fold.map((i) => cells[i]?.text.trim()).filter(Boolean).join(" · ");
        if (under && cells.length === heads.length) {
          link.innerHTML = `<span class="row-name">${link.innerHTML}<small class="row-sub">${escapeHtml(under)}</small></span>`;
          for (const i of fold) cells[i].classList.add("fold");
        }
        link.insertAdjacentHTML("afterbegin", `<img class="thumb" src="/${img}" alt="" loading="lazy" width="40" height="56">`);
        any = true;
      }
      // Two prints of one card look the same in a row, so each row also says which set and season it came from.
      const card = m ? CARDS[idOfSlug.get(m[1]) ?? ""] : undefined;
      if (link && card) {
        const season = seasonOf(card) ?? "";
        const from = [card.fromSet, season && `${season} season`].filter(Boolean).join(" · ");
        if (from) {
          if (!link.querySelector(".row-name")) link.innerHTML = link.innerHTML.replace(/(<img[^>]*>)?([\s\S]*)/, `$1<span class="row-name">$2</span>`);
          link.querySelector(".row-name")!.insertAdjacentHTML("beforeend", `<small class="row-from">${escapeHtml(from)}</small>`);
        }
        row.setAttribute("data-name", card.name);
        row.setAttribute("data-tier", card.place ?? "");
        if (season) row.setAttribute("data-sn", season);
      }
    }
    if (any) {
      table.classList.add("has-thumbs");
      if (table.querySelector("td.fold")) for (const i of fold) heads[i].classList.add("fold");
    }
    table.insertAdjacentHTML("beforebegin", '<div class="table-wrap"></div>');
    const wrap = table.previousElementSibling!;
    table.remove();
    wrap.appendChild(table);
    const rows = table.querySelectorAll("tbody tr");
    // A long run of cards with no published count is folded away under the counted ones.
    const lastCell = (r: HTMLElement) => r.querySelectorAll("td").at(-1);
    const blank = rows.filter((r) => lastCell(r)?.text.trim() === "unpublished");
    for (const r of blank) lastCell(r)!.innerHTML = '<span title="No count: Bandai never published enough to count it">no count</span>';
    if (!foldAfter && blank.length >= 6 && blank.length < rows.length) {
      for (const row of blank) row.remove();
      table.insertAdjacentHTML("beforeend", `<tbody class="more-rows" hidden>${blank.map((r) => r.outerHTML).join("")}</tbody>`);
      const label = `the ${blank.length.toLocaleString("en-US")} cards with no published count`;
      wrap.insertAdjacentHTML("beforeend", `<button type="button" class="more-rows-toggle" aria-expanded="false" data-label="${label}"><span>Show ${label}</span><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>`);
    }
    if (foldAfter && rows.length > foldAfter) {
      // The rest go in a second, hidden body of the same table, so the columns stay lined up.
      const rest = rows.slice(foldAfter);
      for (const row of rest) row.remove();
      table.insertAdjacentHTML("beforeend", `<tbody class="more-rows" hidden>${rest.map((r) => r.outerHTML).join("")}</tbody>`);
      const label = `the other ${rest.length.toLocaleString("en-US")} cards`;
      wrap.insertAdjacentHTML("beforeend", `<button type="button" class="more-rows-toggle" aria-expanded="false" data-label="${label}"><span>Show ${label}</span><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>`);
    }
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
  const index = JSON.parse(fs.readFileSync(path.join(ROOT, "assets", "cards-index.json"), "utf8").replace(/Main Sets/gi, "Main series").replace(/Iconic Promos/g, "Iconic promos")) as Record<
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
      popKey: popKeyOf(pop) - (card.pin ? (50 - card.pin) / 100 : isExact(card) ? 0.001 : 0),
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

// ---- the Events index -------------------------------------------------------

export type EventLink = { href: string; name: string; note: string };
export type EventSection = { title: string; slug: string; more: string; items: EventLink[]; preview: EventLink; /** Card page slugs of the preview's cards, rarest first. */ slugs: string[] };

// The set shown on the Events page for a section. Sections not named here get a fixed pick of their own.
const EVENT_PREVIEW: Record<string, string> = {
  "national-finals": "/event/cs-25-26-winner-card-set-1/",
  "regionals": "/event/online-regional-champion-card-set-2024-vol-2/",
  "world-finals": "/event/championship-2023-world-final-march-3-2024/",
  "treasure-cups": "/event/treasure-cup-march-april-2026/",
};
// Sections of the tools' Events index that the site leaves out: there are no Store Championship sets.
const EVENT_HIDDEN = new Set(["Store Championships and release events"]);
const slugOf = (title: string) => title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/**
 * The Events index as sections: every page of each, and one of them to show as a preview.
 * The tools list the prize card sets in a section of their own; here each set sits with its
 * event series instead, the Regional sets under Regionals and the rest under National Finals,
 * and National Finals leads the page.
 */
export function eventSections(): { intro: string; sections: EventSection[] } {
  const main = readPage("/events/").main;
  const raw = new Map<string, EventLink[]>();
  for (const h2 of main.querySelectorAll("h2")) {
    const list = h2.nextElementSibling;
    if (!list || list.tagName !== "UL") continue;
    const title = text(h2).replace(/\s*\(\d+\)\s*$/, "");
    const items: EventLink[] = list.querySelectorAll("li").map((li) => {
      const a = li.querySelector("a")!;
      return { href: a.getAttribute("href")!, name: text(a), note: text(li).slice(text(a).length).replace(/^\s*—\s*/, "") };
    });
    if (items.length && !EVENT_HIDDEN.has(title)) raw.set(title, items);
  }
  const sets = raw.get("Prize card sets") ?? [];
  raw.delete("Prize card sets");
  const regional = sets.filter((i) => /\bRegionals?\b/.test(i.name));
  const national = sets.filter((i) => !regional.includes(i));
  const waves = raw.get("Regional waves") ?? [];
  raw.delete("Regional waves");
  const finals = raw.get("National Finals") ?? [];
  raw.delete("National Finals");
  if (national.length || finals.length) raw.set("National Finals", [...national, ...finals]);
  if (waves.length || regional.length) raw.set("Regionals", [...waves, ...regional]);
  // The order on the page. A section not named here goes just above the promos.
  const ORDER = ["World Finals", "National Finals", "Special tournaments", "Regionals", "Treasure Cups"];
  const LAST = "Promos and product releases";
  const rank = (t: string) => (t === LAST ? ORDER.length + 1 : ORDER.includes(t) ? ORDER.indexOf(t) : ORDER.length);
  const ordered = [...raw].sort((a, b) => rank(a[0]) - rank(b[0]));

  const sections: EventSection[] = ordered.map(([title, items]) => {
    const slug = slugOf(title);
    // Not truly random: the same page every build, so the site does not change between builds.
    const seed = [...slug].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) % 9973, 7);
    const preview = items.find((i) => i.href === EVENT_PREVIEW[slug]) ?? items[seed % items.length];
    const slugs = readPage(preview.href).main.querySelectorAll("table tbody tr td a")
      .map((a) => a.getAttribute("href")?.match(/^\/card\/([^/]+)\/$/)?.[1]).filter((x): x is string => !!x);
    // "See more special tournaments", but "See more Treasure Cups": names keep their capitals.
    const more = /^\S+ [A-Z]/.test(title) || title === "Regionals" ? title : title[0].toLowerCase() + title.slice(1);
    return { title, slug, more, items, preview, slugs };
  });
  // The opening paragraph counts the tools' sections, so restate its counts for the ones shown here.
  const total = sections.reduce((n, s) => n + s.items.length, 0);
  const parts = sections.map((s) => `${s.items.length} ${s.more}`);
  const index = parts.length > 1 ? `${parts.slice(0, -1).join(", ")}, and ${parts[parts.length - 1]}` : parts.join("");
  const intro = (main.querySelector("p")?.outerHTML ?? "")
    .replace(/\d+ pages\./, `${total} pages.`)
    .replace(/The index is [^.]*\./, `The index is ${index}.`);
  return { intro, sections };
}

export type EventCard = { href: string; image?: string; name: string; number: string; tier: string; pop: string };
/** The cards an event or set page lists, in its order (rarest first). */
export function eventCards(href: string): EventCard[] {
  const images = slugImages();
  return readPage(href).main.querySelectorAll("table tbody tr").flatMap((row) => {
    const cells = row.querySelectorAll("td");
    const link = cells[0]?.querySelector("a");
    const slug = link?.getAttribute("href")?.match(/^\/card\/([^/]+)\/$/)?.[1];
    if (!link || !slug) return [];
    return [{ href: `/card/${slug}/`, image: images.get(slug), name: text(link), number: text(cells[1]), tier: text(cells[2]), pop: text(cells[3]) }];
  });
}
