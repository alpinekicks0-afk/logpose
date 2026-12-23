// What the home page shows, read from the catalog at build time.
import fs from "node:fs";
import path from "node:path";
import { allCards, byRarity, SERIES, type CardLite } from "@/lib/legacy";
import { characters, sectionHref } from "@/lib/catalog";
import { HIGHLIGHTS, STORIES } from "@/lib/stories";

export const cards = [...allCards()].sort(byRarity);
const byId = new Map(cards.map((c) => [c.id, c]));
const pick = (...ids: string[]) => ids.map((id) => byId.get(id)).filter((c): c is CardLite => !!c?.image);

export const pointer = byId.get("fin23-epf-p-033")!;
export const pointerLore = STORIES[pointer.id];
export const pointerHighlights = HIGHLIGHTS[pointer.id] ?? [];

// The rarest cards in ranked order: the same order as the Rarest page.
export const rarest = cards.filter((c) => c.image).slice(0, 8);
// Further down the same ranking, for the home page list to grow into when the panel beside it gets taller.
export const rarestMore = cards.filter((c) => c.image).slice(0, 24);

// The three cards shown on a series tile are its rarest, unless picked by hand here.
// World Finals: one trophy from each year, as 1st place 25-26, 2nd place 2023, 3rd place 2024.
const FAN: Record<string, string[]> = {
  worlds: ["wf2526-1st", "luffy-op05-119-silver-wf23", "luffy-op07-109-bronze-wf24"],
  nationals: ["zoro-st21-015-1st-fin2526", "yamato-op04-112-1st-fin24", "op14-069-1st-fin2627"],
  regionals: ["on24-ch-v3-op07-091", "luffy-st10-006-2024", "zoro-op09-076-regional-s1"],
  treasure: ["luffy-op13-118-tc2026", "sanji-op10-005-tc2025", "zoro-op01-025-tc2023"],
  special: ["luffy-prb02-005-textured-rb26", "ff-trophy-na", "luffy-op11-040-egb26"],
  promos: ["pr-eb02-010-p2", "pr-nike-luffy", "pr-cn1-op01-016-07"],
  mainsets: ["ms-st01-012-p3", "ms-op13-118-p3", "ms-op17-118-p2"],
  storecs: ["preanniv4-p-110", "preanniv1-p-041", "preop16-p-135"],
  serials: ["zoro-op12-020-serial", "nami-op08-106-serial-cs2627", "luffy-st01-001-serial-2023"],
};
export const series = SERIES.map(([key, label, slug]) => {
  const list = cards.filter((c) => c.series.includes(key));
  const picked = pick(...(FAN[key] ?? []));
  return { key, label, slug, href: sectionHref(key), total: list.length, fan: picked.length === 3 ? picked : list.filter((c) => c.image).slice(0, 3) };
});
const seriesOf = (key: string) => series.find((s) => s.key === key)!;

// Characters, the ones with the most cards first. Each links to its own page when it has one.
const characterPage = (name: string) => {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return fs.existsSync(path.resolve("public", "character", slug, "index.html")) ? `/character/${slug}/` : "/characters/";
};
export const people = characters()
  .map((ch) => ({ name: ch.name, href: characterPage(ch.name), total: ch.ranked.length + ch.extra.length, champ: ch.ranked.length, card: [...ch.ranked, ...ch.extra].map((id) => byId.get(id)).find((c) => c?.image) }))
  .filter((p): p is typeof p & { card: CardLite } => !!p.card)
  .sort((a, b) => b.total - a.total);

const artistMap = new Map<string, CardLite[]>();
for (const c of cards) for (const a of (c.artist ?? "").split(" / ").map((x) => x.trim()).filter(Boolean)) artistMap.set(a, [...(artistMap.get(a) ?? []), c]);
const artists = [...artistMap].map(([name, list]) => ({ name, total: list.length, fan: list.filter((c) => c.image).slice(0, 3) })).sort((a, b) => b.total - a.total);

/** The parts of the catalog that are not championship prize cards, and other ways to browse it. */
export const beyond = [
  { title: "Main series", href: sectionHref("mainsets"), count: `${seriesOf("mainsets").total} cards`, text: "The chase cards of every booster: SPs, manga rares and treasure rares, set by set.", fan: seriesOf("mainsets").fan },
  { title: "Iconic promos", href: sectionHref("promos"), count: `${seriesOf("promos").total} cards`, text: "The promos collectors talk about, from anniversary cards to brand collaborations.", fan: seriesOf("promos").fan },
  { title: "Characters", href: "/characters/", count: `${people.length} characters`, text: "Every tracked card of a character in one place, from Luffy down.", fan: people.slice(0, 3).map((p) => p.card) },
  { title: "Illustrators", href: "/illustrators/", count: `${artists.length} illustrators`, text: "Cards grouped by the artist credited for the exact printing.", fan: artists[0]?.fan ?? [] },
];
