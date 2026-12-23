// Everything the search palette can find: cards, characters, illustrators and folders.
// Loaded the first time the palette is opened.
import {
  CARDS, CS_GROUPS, CSSET_TABS, SCHEDULES, SECTIONS, SETS, TAB_ALIASES, TAB_NAMES, TAB_SLUG, RETIRED_TABS, sectionHref,
  cardHref, characters, popKey, popText, tabOf,
} from "@/lib/catalog";

export function GET() {
  const cards = Object.keys(CARDS).map((id) => {
    const c = CARDS[id];
    const tab = tabOf(id);
    const seasons = [...new Set((c.dist ?? []).map((d) => SCHEDULES[d.schedule]?.season).filter(Boolean))];
    const labels = [...new Set((c.dist ?? []).map((d) => SCHEDULES[d.schedule]?.label).filter(Boolean))];
    const num = c.number ?? "";
    const hay = [c.name, c.alias, c.artist, num, c.place, c.variant, c.fromSet, c.placement, c.kind, seasons.join(" "), labels.join(" "), TAB_NAMES[tab], num.replace(/-/g, ""), num.replace(/-/g, " ")]
      .filter(Boolean).join(" ").toLowerCase();
    const k = popKey(c);
    return { n: c.name, no: num, t: c.place ?? "", h: cardHref(id), i: c.image ?? "", p: popText(c), k: Number.isFinite(k) ? k : null, fs: c.fromSet ?? "", se: seasons[0] ?? "", st: c.fromSet || seasons[0] ? "" : String(c.set ?? "").split(" — ")[0], hay };
  }).filter((c) => c.h).sort((a, b) => (a.k ?? Infinity) - (b.k ?? Infinity) || a.n.localeCompare(b.n));

  const chars = characters().map((ch) => {
    const cat = SECTIONS.characters.categories.find((c) => c.name === ch.name);
    return { name: ch.name, count: ch.ranked.length, total: ch.ranked.length + ch.extra.length, cover: CARDS[[...ch.ranked, ...ch.extra].find((id) => CARDS[id].image) ?? ""]?.image ?? "", alias: (cat?.match ?? "").toLowerCase().replace(/[\^$\\()?|]/g, " ") };
  });
  const ills = (SECTIONS.illustrators?.categories ?? []).map((c) => ({ name: c.name, count: c.cards.length, cover: CARDS[c.cards.find((id) => CARDS[id]?.image) ?? ""]?.image ?? "" }));

  const folders: { title: string; sub: string; count: number; cover: string; hay: string; key: string; kind: string; href: string }[] = [];
  const cover = (ids: string[]) => CARDS[ids.find((id) => CARDS[id]?.image) ?? ""]?.image ?? "";
  for (const tab of Object.keys(SECTIONS)) {
    const s = SECTIONS[tab];
    if (s.dynamic || !TAB_SLUG[tab]) continue;
    const tabName = TAB_NAMES[tab] ?? tab;
    const base = tab === "illustrators" ? "/illustrators/" : `/s/${TAB_SLUG[tab]}/`;
    const alias = TAB_ALIASES[tab] ?? "";
    for (const cat of s.categories) {
      folders.push({ kind: "season", key: "", title: cat.name, count: cat.cards.length, cover: cover(cat.cards), hay: `${tabName} ${alias} ${cat.name}`.toLowerCase(), sub: `${tabName} · season folder`, href: `${base}?view=season&open=${encodeURIComponent(cat.name)}` });
    }
    if (!CSSET_TABS.has(tab)) continue;
    const all = [...new Set(s.categories.flatMap((c) => c.cards))].filter((id) => CARDS[id] && (!CARDS[id].serial || CARDS[id].kind === "trophy"));
    for (const g of CS_GROUPS) {
      const ids = all.filter((id) => (g.kind ? CARDS[id].kind === g.kind : CARDS[id].kind !== "sheet" && (g.match ?? [g.key]).includes(CARDS[id].place ?? "")));
      if (!ids.length) continue;
      const extra = g.key === "Champion" ? " winner winners champion champions 1st first place" : g.key === "Uncut Sheet" ? " sheets uncut" : g.key === "Top 32" ? " finalist finalists" : "";
      folders.push({ kind: "csset", key: g.key, title: g.title, count: ids.length, cover: cover(ids), hay: `${tabName} ${alias} ${g.title} ${g.key}${extra}`.toLowerCase(), sub: `${tabName} · CS Set view`, href: `${base}?view=csset&open=${encodeURIComponent(g.title)}` });
      for (const S of SETS.filter((S) => S.tab === tab && ids.some((id) => CARDS[id].fromSet === S.name))) {
        const sids = ids.filter((id) => CARDS[id].fromSet === S.name);
        folders.push({ kind: "set", key: g.key, title: S.name, count: sids.length, cover: cover(sids), hay: `${tabName} ${alias} ${S.name} ${S.season} ${g.key}`.toLowerCase(), sub: `${tabName} · ${g.title}`, href: `${base}?view=csset&open=${encodeURIComponent(g.title)}&pack=${encodeURIComponent(S.name)}` });
      }
    }
  }
  // Folders of a section that has no page of its own any more open the Cards page with that series ticked.
  for (const f of folders) for (const tab of RETIRED_TABS) if (f.href.startsWith(`/s/${TAB_SLUG[tab]}/`)) f.href = sectionHref(tab);
  return new Response(JSON.stringify({ cards, chars, ills, folders }), { headers: { "Content-Type": "application/json" } });
}
