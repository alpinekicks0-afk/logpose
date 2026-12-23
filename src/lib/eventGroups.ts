// How one Events section is laid out: its sets, in order, under small headings.
// The Events page and the section's own page both count from here, so their numbers always agree.
import { eventCards, type EventSection } from "@/lib/legacy";

export type SetRow = { name: string; note: string; href?: string; cards: ReturnType<typeof eventCards> };
export type Group = { title?: string; sets: SetRow[] };

export function eventGroups(s: EventSection): { groups: Group[]; total: number } {
  let sets: SetRow[] = s.items.map((i) => ({ ...i, cards: eventCards(i.href) }));
  // Oldest first on every page, so the first sets stay at the top as new ones are added below.
  const year = (x: SetRow) => Number(x.name.match(/\b20\d\d\b/)?.[0] ?? 9999);
  const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const month = (x: SetRow) => Math.min(99, ...(x.name.toLowerCase().match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/g) ?? []).map((m) => MONTHS.indexOf(m)));
  if (s.slug === "treasure-cups" || s.slug === "world-finals") sets.reverse();
  if (s.slug === "special-tournaments") sets = sets.map((x, i) => ({ x, i })).sort((a, b) => year(a.x) - year(b.x) || month(a.x) - month(b.x) || a.i - b.i).map((o) => o.x);
  if (s.slug === "regionals") {
    // The season and wave pages arrive newest first; the card sets after them are already oldest first.
    const waves = sets.filter((x) => x.name.startsWith("Championship"));
    sets = [...waves.reverse(), ...sets.filter((x) => !x.name.startsWith("Championship"))];
  }
  const PODIUM = ["Champion", "2nd Place", "3rd Place"];
  const count = (n: number) => `${n} ${n === 1 ? "card" : "cards"}`;
  let groups: Group[] = [{ sets }];
  if (s.slug === "world-finals") {
    // Each World Final's three podium trophies are a set of their own; the DON!! cards from all of them make one more.
    const dons = sets.flatMap((x) => x.cards.filter((c) => !PODIUM.includes(c.tier)));
    sets = sets.map((x) => {
      const cards = x.cards.filter((c) => PODIUM.includes(c.tier));
      return { ...x, cards, note: count(cards.length) };
    });
    if (dons.length) sets.push({ name: "World Final DON!! cards", note: count(dons.length), cards: dons });
    groups = [{ sets }];
  }
  if (s.slug === "national-finals") {
    // A page that mixes tiers is a whole Finals event: only its trophy cards are shown, as that event's podium set.
    // Every other page is one prize pack, filed by the tier of its cards.
    const PACKS: [string, string][] = [
      ["Champion", "Champion packs"],
      ["Textured Finalist Pack", "Textured finalist packs"],
      ["Top 16", "Top player finalist packs"],
      ["Top Player Pack", "Top player packs"],
    ];
    const TROPHY = PODIUM;
    const isEvent = (x: SetRow) => new Set(x.cards.map((c) => c.tier)).size > 1;
    const inPacks = new Set(sets.filter((x) => !isEvent(x)).flatMap((x) => x.cards.map((c) => c.href)));
    const events = sets.filter(isEvent).reverse();
    const podium = events.map((x) => {
      const cards = x.cards
        .filter((c) => TROPHY.includes(c.tier) && !inPacks.has(c.href))
        .sort((a, b) => TROPHY.indexOf(a.tier) - TROPHY.indexOf(b.tier));
      return { ...x, cards, note: count(cards.length) };
    });
    // Two Finals seasons that gave out the very same trophies are one podium set, named for the whole period.
    const PERIOD: Record<string, string> = {
      "Championship 25-26": "August 2025–February 2026",
      "Championship 2024": "September 2024–January 2025",
    };
    const merged: SetRow[] = [];
    for (const x of podium) {
      const key = x.cards.map((c) => c.href).join("|");
      const same = merged.find((m) => m.cards.map((c) => c.href).join("|") === key);
      if (!same) { merged.push({ ...x }); continue; }
      const season = x.name.split(" · ")[0];
      same.name = PERIOD[season] ? `${season} · Finals (${PERIOD[season]})` : `${season} · Finals, all seasons`;
      same.href = undefined;
    }
    groups = [
      { title: "Podium cards", sets: merged },
      ...PACKS.map(([tier, title]) => ({ title, sets: sets.filter((x) => !isEvent(x) && x.cards[0]?.tier === tier) })),
    ].filter((g) => g.sets.length);
    // The Top 8 jumbo cards are not podium trophies: they sit together in a section of their own, last.
    const jumbos = events.flatMap((x) => x.cards.filter((c) => /\(Jumbo Card/.test(c.name)));
    if (jumbos.length) groups.push({ title: "Jumbo cards", sets: [{ name: "National Finals jumbo cards", note: count(jumbos.length), cards: jumbos }] });
    const rest = sets.filter((x) => !isEvent(x) && !PACKS.some(([tier]) => x.cards[0]?.tier === tier));
    if (rest.length) groups.push({ title: "Other sets", sets: rest });
  }
  if (s.slug === "regionals") {
    // The season and wave pages mix every prize. Their champion and finalist cards already have card-set pages of
    // their own, so a wave shows only what is left: its main prizing (Top 8 / 16 / 32 / 64).
    const isWave = (x: SetRow) => x.name.startsWith("Championship");
    const inSets = new Set(sets.filter((x) => !isWave(x)).flatMap((x) => x.cards.map((c) => c.href)));
    const main = sets.filter(isWave).map((x) => {
      const cards = x.cards.filter((c) => !inSets.has(c.href));
      return { ...x, cards, note: count(cards.length) };
    }).filter((x) => x.cards.length);
    const of = (tier: string) => sets.filter((x) => !isWave(x) && x.cards[0]?.tier === tier);
    const rest = sets.filter((x) => !isWave(x) && !["Champion", "Finalist"].includes(x.cards[0]?.tier ?? ""));
    groups = [
      { title: "Regional champion card sets", sets: of("Champion") },
      { title: "Regional finalist card sets", sets: of("Finalist") },
      { title: "Main prizing (Top 8 / 16 / 64)", sets: main },
      { title: "Other sets", sets: rest },
    ].filter((g) => g.sets.length);
  }
  return { groups, total: groups.reduce((n, g) => n + g.sets.length, 0) };
}
