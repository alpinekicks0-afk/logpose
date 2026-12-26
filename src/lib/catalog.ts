// The full card catalog, loaded at build time.
//
// The catalog is public/assets/data.*.js (cards, schedules, sources, sections).
// A few more tables (the Featured groups, spotlight lore, release dates) still
// live in the previous single-page site, public/index.html, so they are read
// from there. The counting rules below are the same ones that page used.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const ROOT = path.resolve("public");

/**
 * An estimate of the copies a store-level round handed out, for a round the documented count leaves out.
 * It never enters a population: the card's own page shows it beside the documented count, and nothing else reads it.
 */
export type StoreEstimate = { copies: number; low?: number; high?: number; basis?: string; note: string; links?: { title: string; url: string }[] };
export type Dist = { schedule: string; perEvent: number; placement?: string; est?: StoreEstimate };
export type Gap = { status?: string; title: string; text: string };
export type Card = {
  name: string;
  number: string;
  place?: string;
  variant?: string;
  set?: string;
  fromSet?: string;
  mainset?: string;
  kind?: string;
  serial?: boolean;
  /** pulled from a boxed product rather than awarded at events */
  reprintOf?: string;
  pin?: number;
  pulled?: { boxes: number; withCard: number };
  language?: string;
  distributed?: string;
  placement?: string;
  image?: string;
  artist?: string;
  lore?: string;
  popOverride?: string;
  uncountable?: boolean;
  packs?: boolean;
  cardsPerPack?: number;
  types?: number;
  dist?: Dist[];
  gaps?: Gap[];
  sources?: string[];
  alias?: string;
};
export type EventRow = { region: string; org?: string; city?: string; date: string; kind?: string; extra?: string[] };
export type Schedule = {
  season: string;
  label: string;
  type?: string;
  src: string;
  region?: string;
  period?: string;
  events: EventRow[];
  count?: number;
  countNote?: string;
  ended?: boolean;
  ongoing?: boolean;
  storeLevel?: boolean;
};
export type Source = { title: string; url: string; what?: string };
export type Category = { name: string; group?: string; blurb?: string; note?: string; cards: string[]; match?: string; exclude?: string };
export type Section = { title: string; blurb: string; categories: Category[]; dynamic?: boolean; byArtist?: boolean };
export type PrizeSet = { tab: string; id: string; name: string; season: string; place?: string; distributed: string };
export type CsGroup = { key: string; title: string; blurb: string; match?: string[]; kind?: string };
export type FeaturedGroup = { title: string; sub: string; ids: string[] };

type Raw = {
  CARDS: Record<string, Card>;
  SECTIONS: Record<string, Section>;
  SCHEDULES: Record<string, Schedule>;
  SRC: Record<string, Source>;
  SETS: PrizeSet[];
  CS_GROUPS: CsGroup[];
  FEATURED: { hero: { id: string; kicker: string; title: string; lore: string }; tier: { title: string; sub: string; ids: string[] }; groups: FeaturedGroup[] };
  SPOTLIGHT: Record<string, { title: string; lore: string }>;
  MS_TIER: Record<string, string>;
  MS_RELEASE: Record<string, string>;
  ICONIC_ART: Record<string, { title: string; img: string; src: string; url: string; text: string }>;
  SEARCH_ALIASES: Record<string, string>;
  TAB_NAMES: Record<string, string>;
  TAB_ALIASES: Record<string, string>;
};

function loadRaw(): Raw {
  const assets = path.join(ROOT, "assets");
  const dataFile = fs.readdirSync(assets).find((f) => /^data\.[0-9a-f]+\.js$/.test(f));
  if (!dataFile) throw new Error("public/assets/data.*.js not found");
  const lines = fs.readFileSync(path.join(ROOT, "index.html"), "utf8").replace(/Main Sets/gi, "Main series").replace(/Iconic Promos/g, "Iconic promos").split("\n");
  const grab = (name: string, end?: string) => {
    const start = lines.findIndex((l) => l.startsWith(`const ${name} = `));
    if (start < 0) throw new Error(`${name} not found in public/index.html`);
    if (!end) return lines[start];
    const stop = lines.findIndex((l, i) => i > start && l.trimEnd() === end);
    return lines.slice(start, stop + 1).join("\n");
  };
  const tables = [
    grab("CS_GROUPS", "];"),
    grab("FEATURED", "};"),
    grab("SPOTLIGHT"),
    grab("MS_TIER"),
    grab("MS_RELEASE"),
    grab("ICONIC_ART"),
    grab("GEAR5"),
    grab("PRB_MANGA"),
    grab("SEARCH_ALIASES"),
    grab("TAB_NAMES"),
    grab("TAB_ALIASES"),
  ].join("\n");
  const ctx: Record<string, unknown> = {};
  vm.createContext(ctx);
  // Shown as Main Series; the data and the addresses keep the old name.
  vm.runInContext(fs.readFileSync(path.join(assets, dataFile), "utf8").replace(/Main Sets/gi, "Main series").replace(/Iconic Promos/g, "Iconic promos"), ctx);
  const out = vm.runInContext(
    tables +
      "\nFEATURED.groups.forEach(g => { g.ids = g.pick(); });" +
      "\nJSON.stringify({CARDS, SECTIONS, SCHEDULES, SRC, SETS, CS_GROUPS, FEATURED, SPOTLIGHT, MS_TIER, MS_RELEASE, ICONIC_ART, SEARCH_ALIASES, TAB_NAMES, TAB_ALIASES})",
    ctx,
  ) as string;
  return JSON.parse(out) as Raw;
}

const raw = loadRaw();
export const { CARDS, SECTIONS, SCHEDULES, SRC, SETS, CS_GROUPS, FEATURED, SPOTLIGHT, MS_TIER, MS_RELEASE, ICONIC_ART, TAB_NAMES, TAB_ALIASES } = raw;
for (const [id, alias] of Object.entries(raw.SEARCH_ALIASES)) if (CARDS[id]) CARDS[id].alias = alias;

// Red Bull Double DON!! is a Special Tournament. The catalog also lists it as a
// collaboration folder under Iconic Promos; here it is filed under Special
// Tournaments only.
export const NOT_PROMOS = new Set<string>();
if (SECTIONS.promos) {
  SECTIONS.promos.categories = SECTIONS.promos.categories.filter((c) => {
    if (!/^Red Bull/i.test(c.name ?? "")) return true;
    for (const id of c.cards ?? []) NOT_PROMOS.add(id);
    return false;
  });
  SECTIONS.promos.blurb = notPromosText(SECTIONS.promos.blurb ?? "");
}
/** Takes Red Bull out of the Iconic Promos description the tools wrote. */
export function notPromosText(text: string): string {
  return text.replaceAll("Nike, Red Bull and PSA", "Nike and PSA");
}

export const CARD_SLUGS: Record<string, string> = JSON.parse(
  fs.readFileSync(path.join(ROOT, "assets", "card-slugs.js"), "utf8").replace(/^var CARD_SLUGS = /, "").replace(/;\s*$/, ""),
);

/** Address of a card's page. Uncut sheets have no page written by the Python tools, so they get one here. */
export function cardHref(id: string): string {
  const slug = CARD_SLUGS[id];
  if (slug) return `/card/${slug}/`;
  return CARDS[id]?.kind === "sheet" ? `/card/${id}/` : "";
}

export const TAB_SLUG: Record<string, string> = {
  treasure: "treasure-cup", regionals: "regionals", nationals: "national-finals", worlds: "world-finals",
  storecs: "store-championship", special: "special-tournaments", mainsets: "main-sets", serials: "serialized",
  promos: "iconic-promos", illustrators: "illustrators",
};
/** Sections that no longer have a page of their own: they open the Cards page with the matching filter ticked. */
export const RETIRED_TABS = new Set(["worlds", "nationals", "regionals", "treasure", "serials", "special", "storecs", "mainsets", "promos"]);
/** Main Series and Iconic Promos are one of the three kinds at the top of the Cards filters, not a series. */
const KIND_TABS: Record<string, string> = { mainsets: "main", promos: "promos" };
/** Where a section's name links to. */
export const sectionHref = (tab: string) => (KIND_TABS[tab] ? `/cards/?kind=${KIND_TABS[tab]}` : RETIRED_TABS.has(tab) ? `/cards/?series=${tab}` : tab === "illustrators" ? "/illustrators/" : `/s/${TAB_SLUG[tab]}/`);
export const SLUG_TAB: Record<string, string> = Object.fromEntries(Object.entries(TAB_SLUG).map(([k, v]) => [v, k]));
export const VIEW_TABS = new Set(["regionals", "treasure", "nationals", "worlds", "storecs", "special", "serials", "mainsets", "promos"]);
export const CSSET_TABS = new Set(["regionals", "treasure", "nationals", "worlds"]);
export const REGIONS = ["North America", "Europe", "Latin America", "Oceania"];

// ---- counting ---------------------------------------------------------------

export const TODAY = new Date().toISOString().slice(0, 10);
export const played = (ev: EventRow) => ev.date <= TODAY;

export function totals(c: Card) {
  let all = 0, toDate = 0, events = 0, eventsToDate = 0, ongoing = false, unknown = false, perEventUnknown = 0;
  for (const d of c.dist ?? []) {
    const s = SCHEDULES[d.schedule];
    if (!s) continue;
    if (s.storeLevel) { unknown = true; perEventUnknown += d.perEvent; continue; }
    const n = s.events.length || s.count || 0;
    const m = s.events.length ? s.events.filter(played).length : s.count && s.ended ? s.count : 0;
    all += n * d.perEvent; toDate += m * d.perEvent; events += n; eventsToDate += m;
    if (s.ongoing) ongoing = true;
  }
  if (c.uncountable) unknown = true;
  let packsAll = 0, packsToDate = 0;
  if (c.packs) {
    packsAll = all; packsToDate = toDate;
    const f = (c.cardsPerPack || 1) / (c.types || 1);
    all = Math.floor(all * f); toDate = Math.floor(toDate * f);
  }
  return { all, toDate, events, eventsToDate, ongoing, unknown, perEventUnknown, packsAll, packsToDate };
}

const NOT_OUT_YET = 1e9;
/** The number a card is ranked by: fewest copies first, unpublished last. */
export function popKey(c: Card): number {
  // A card with pin:N sorts ahead of the other cards that share its count, in pin order.
  // Otherwise an exact count ranks ahead of a floor: "1" before "1+".
  const k = popKeyRaw(c);
  if (!Number.isFinite(k)) return k;
  return c.pin ? k - (50 - c.pin) / 100 : isExact(c) ? k - 0.001 : k;
}
/** True when the count is exact rather than a floor: a numbered "1/1", or a placement that states how many exist. */
export function isExact(c: Card): boolean {
  if (c.popOverride) return /^\d+\/\d+$/.test(String(c.popOverride));
  const m = /\((\d+) in the world/.exec(c.placement ?? "");
  if (!m || !c.dist) return false;
  const t = totals(c);
  return !t.unknown && !t.ongoing && !c.packs && t.all === Number(m[1]);
}
/** The number a card shows, for lists ordered by what a visitor reads: copies documented to date. Ties: exact first, then pins. */
export function shownKey(c: Card): number {
  const m = popText(c).replace(/,/g, "").match(/\d+/);
  if (!m) return Infinity;
  return Number(m[0]) - (c.pin ? (50 - c.pin) / 100 : isExact(c) ? 0.001 : 0);
}
function popKeyRaw(c: Card): number {
  if (c.popOverride) {
    const m = String(c.popOverride).match(/[\d,]+/);
    if (m) { const n = parseInt(m[0].replace(/,/g, ""), 10); if (!isNaN(n)) return n; }
  }
  if (!c.dist) return Infinity;
  const t = totals(c);
  if (c.uncountable || (t.unknown && !t.events)) return Infinity;
  // A season still being played ranks by its full schedule, and a card with no
  // copies handed out yet sorts after every card that exists.
  if (t.ongoing) return t.toDate ? t.all : NOT_OUT_YET + t.all;
  return t.all;
}

/** The population as shown on a tile, such as "208+", "≈52+", "1/1" or "unpublished". */
export function popText(c: Card): string {
  if (c.popOverride) return c.popOverride;
  if (!c.dist) return "unpublished";
  const t = totals(c);
  const pre = c.packs ? "≈" : "";
  if (c.uncountable || (t.unknown && !t.events)) return "unpublished";
  return pre + (t.ongoing ? t.toDate : t.all).toLocaleString("en-US") + (isExact(c) ? "" : "+");
}

const MONTHS: Record<string, number> = { january: 0, february: 1, march: 2, april: 3, may: 4, june: 5, july: 6, august: 7, september: 8, october: 9, november: 10, december: 11 };
/** When a card first came out, as a timestamp, or null when no date was published. */
export function cardDate(c: Card): number | null {
  if (c.mainset && MS_RELEASE[c.mainset]) return Date.parse(MS_RELEASE[c.mainset]);
  let best: number | null = null;
  for (const d of c.dist ?? []) {
    const s = SCHEDULES[d.schedule];
    if (!s) continue;
    for (const e of s.events ?? []) {
      const t = Date.parse(e.date);
      if (!isNaN(t)) best = best === null ? t : Math.min(best, t);
    }
  }
  if (best !== null) return best;
  const text = [c.variant, c.distributed, c.placement, c.set].filter(Boolean).join(" ");
  const m = text.match(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),\s*(20\d{2})\b/i);
  if (m) return Date.UTC(+m[3], MONTHS[m[1].toLowerCase()], +m[2]);
  const y = text.match(/\b(20[2-9]\d)\b/);
  if (y) return Date.UTC(+y[1], 0, 1);
  return null;
}

// ---- seasons ------------------------------------------------------------------

const seasonToken = (name?: string) => name?.match(/^Championship (\d\d-\d\d|20\d\d)/)?.[1];
/** Each Championship season with the date of its first event, oldest first. */
const SEASON_STARTS: [string, number][] = (() => {
  const start = new Map<string, number>();
  for (const s of Object.values(SCHEDULES)) {
    const token = seasonToken(s.season);
    if (!token) continue;
    for (const e of s.events ?? []) {
      const t = Date.parse(e.date);
      if (!isNaN(t) && t < (start.get(token) ?? Infinity)) start.set(token, t);
    }
  }
  return [...start].sort((a, b) => a[1] - b[1]);
})();
/** Seasons newest first, for filter menus. */
export const SEASONS = SEASON_STARTS.map(([token]) => token).reverse();

/**
 * The Championship season a card was first handed out in, such as "26-27" or "2024".
 * Cards from a Championship event take that event's season; every other card takes
 * the season running on the day it first came out. Undated cards have none.
 */
export function seasonOf(c: Card): string | undefined {
  const tokens = (c.dist ?? []).map((d) => seasonToken(SCHEDULES[d.schedule]?.season)).filter(Boolean) as string[];
  if (tokens.length) return SEASON_STARTS.find(([t]) => tokens.includes(t))?.[0] ?? tokens.sort()[0];
  const d = cardDate(c);
  if (d === null) return undefined;
  if (!SEASON_STARTS.length || d < SEASON_STARTS[0][1]) return String(new Date(d).getUTCFullYear());
  let season = SEASON_STARTS[0][0];
  for (const [token, start] of SEASON_STARTS) if (d >= start) season = token;
  return season;
}

/** Where a prize card sits in placement order: champions first, packs and sheets last. */
export function groupRank(c: Card): number {
  if (c.kind === "sheet") return CS_GROUPS.findIndex((g) => g.kind === "sheet");
  if (c.serial && c.kind !== "trophy") return 3.5;
  const i = CS_GROUPS.findIndex((g) => !g.kind && (g.match ?? [g.key]).includes(c.place ?? ""));
  return i >= 0 ? i : CS_GROUPS.length;
}

const MS_ORDER = ["Crew Alt-Art", "Oda Signature", "Special Manga", "Manga Leader", "Manga Rare", "PRB-01 Manga Reprint", "Event Manga", "Gold SSP", "Silver SSP", "Demon Pack SSP", "Wanted SP", "Special Alt-Art", "SP Card", "Anime 25th parallel", "Chinese TR", "French TR", "Japanese TR", "Treasure Rare", "Leader Alt-Art", "Alt-Art", "Secret Rare"];
export const msRank = (c: Card) => { const i = MS_ORDER.indexOf(c.place ?? ""); return i < 0 ? MS_ORDER.length : i; };

export const artistNames = (c: Card) => (c.artist ? String(c.artist).split(" / ").map((x) => x.trim()).filter(Boolean) : []);

/** The section a card is filed under. */
export function tabOf(id: string): string {
  const keys = Object.keys(SECTIONS);
  return (
    keys.find((k) => !SECTIONS[k].dynamic && SECTIONS[k].categories.some((c) => (c.cards ?? []).includes(id))) ??
    keys.find((k) => SECTIONS[k].categories.some((c) => (c.cards ?? []).includes(id))) ??
    "regionals"
  );
}

// ---- the Character Index ------------------------------------------------------

export type CharacterEntry = { name: string; blurb: string; ranked: string[]; extra: string[] };
let characterCache: CharacterEntry[] | undefined;
export function characters(): CharacterEntry[] {
  if (characterCache) return characterCache;
  const ids = Object.keys(CARDS);
  characterCache = (SECTIONS.characters?.categories ?? []).map((cat) => {
    const re = new RegExp(cat.match ?? "$^", "i");
    const ex = cat.exclude ? new RegExp(cat.exclude, "i") : null;
    const hit = (id: string) => re.test(CARDS[id].name) && !(ex && ex.test(CARDS[id].name));
    const ranked = ids.filter((id) => !id.startsWith("ms-") && hit(id) && popKey(CARDS[id]) !== Infinity);
    // Rarest first by the number each card shows. Ties run A to Z, then by card number.
    ranked.sort((a, b) => shownKey(CARDS[a]) - shownKey(CARDS[b]) || CARDS[a].name.localeCompare(CARDS[b].name) || String(CARDS[a].number).localeCompare(String(CARDS[b].number)));
    const seen = new Set(ranked);
    const rest = ids.filter((id) => !seen.has(id) && hit(id) && CARDS[id].kind !== "sheet");
    const ms = rest.filter((id) => id.startsWith("ms-"));
    const pr = rest.filter((id) => !id.startsWith("ms-"));
    ms.sort((a, b) => msRank(CARDS[a]) - msRank(CARDS[b]) || String(CARDS[a].number).localeCompare(String(CARDS[b].number)));
    pr.sort((a, b) => String(CARDS[a].place).localeCompare(String(CARDS[b].place)) || String(CARDS[a].number).localeCompare(String(CARDS[b].number)));
    return { name: cat.name, blurb: cat.blurb ?? "", ranked, extra: ms.concat(pr) };
  });
  return characterCache;
}

// ---- what a tile needs, small enough to send to the browser --------------------

export type Tile = {
  /** name */ n: string;
  /** number */ no: string;
  /** tier or placement */ t: string;
  /** image path */ i: string;
  /** page address, empty when the card has no page */ h: string;
  /** population text */ p: string;
  /** population rank; null when unpublished */ k: number | null;
  /** release date as a timestamp; null when unknown */ d: number | null;
  /** season first handed out, when known */ sn?: string;
  /** placement rank */ r: number;
  /** main-set rarity rank */ m: number;
  /** prize set it came in */ fs?: string;
  /** kind: sheet, trophy… */ kd?: string;
  /** serial-numbered */ sr?: boolean;
  /** language */ l?: string;
  /** variant line, shown on ranked lists */ v?: string;
};

export function tileOf(id: string): Tile {
  const c = CARDS[id];
  const k = popKey(c);
  return {
    n: c.name, no: c.number, t: c.place ?? "", i: c.image ?? "", h: cardHref(id), p: popText(c),
    k: Number.isFinite(k) ? k : null, d: cardDate(c), r: groupRank(c), m: msRank(c),
    sn: seasonOf(c), fs: c.fromSet || undefined, kd: c.kind || undefined, sr: c.serial || undefined, l: c.language || undefined, v: c.variant || undefined,
  };
}

export function tilesFor(ids: Iterable<string>): Record<string, Tile> {
  const out: Record<string, Tile> = {};
  for (const id of ids) if (CARDS[id] && !out[id]) out[id] = tileOf(id);
  return out;
}
