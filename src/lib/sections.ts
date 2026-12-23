// Turns a catalog section into what the section page shows: its folders for
// each view, the order for the Browse view, and the tiles for every card.
import { CARDS, CARD_SLUGS, CS_GROUPS, CSSET_TABS, SECTIONS, SETS, VIEW_TABS, cardDate, characters, groupRank, popKey, tilesFor, type Tile } from "./catalog";
import { eventSections } from "./legacy";
import { eventGroups } from "./eventGroups";

export type Pack = { name: string; meta: string; cards: string[] };
export type Folder = {
  name: string;
  group?: string;
  blurb?: string;
  /** Shown in place of cards when the folder has none of its own. */
  note?: string;
  cards: string[];
  /** Newest card date in the folder, for sorting folders. */
  date: number | null;
  /** Cards kept together by the pack they came in. */
  packs?: Pack[];
  /** A second, collapsed list under the main one. */
  extra?: Pack;
  /** Show the variant line under each card. */
  ranked?: boolean;
  /** Shown in place of "N cards" on the folder's heading. */
  countLabel?: string;
  /** Links shown under the folder: the folder's own page, and the page listing the rest of its group. */
  links?: { href: string; label: string; primary?: boolean }[];
};
export type BrowseGroup = { title: string; cards: string[] };
export type SectionModel = {
  tab: string;
  title: string;
  blurb: string;
  views: ("season" | "csset" | "browse")[];
  seasonLabel: string;
  /** Folders can be sorted newest or oldest first. */
  sortable: boolean;
  /** Offer a box that filters folders by name (long lists). */
  filterable: boolean;
  folders: Folder[];
  csFolders: Folder[];
  browse: BrowseGroup[];
  browseNote: string;
  total: number;
  tiles: Record<string, Tile>;
};

const folderDate = (ids: string[]) => {
  let best: number | null = null;
  for (const id of ids) {
    const d = CARDS[id] ? cardDate(CARDS[id]) : null;
    if (d !== null) best = best === null ? d : Math.max(best, d);
  }
  return best;
};

const BROWSE_MS: Record<string, number> = { "Crew Alt-Art": 0, "Special Manga": 1, "Gold SSP": 2, "Silver SSP": 3, "Oda Signature": 4, "Manga Rare": 5, "PRB-01 Manga Reprint": 5, "Manga Leader": 6, "Event Manga": 7, "Special Alt-Art": 8, "Demon Pack SSP": 8, "Wanted SP": 9, "SP Card": 10, "Chinese TR": 11, "French TR": 12, "Japanese TR": 13, "Treasure Rare": 14, "Anime 25th parallel": 15, "Leader Alt-Art": 16, "Alt-Art": 17, "Secret Rare": 18 };
const BROWSE_MS_HEADS = ["Crew alternate arts", "Special Mangas: OP-13 Red Mangas and Gol.D.Roger", "Gold SSPs", "Silver SSPs", "Oda Signature", "Manga Rares", "Manga Leaders", "Event Mangas", "Special alternate arts", "Wanted-poster SPs", "SP Cards", "Chinese-exclusive Treasure Rares", "French-exclusive Treasure Rares", "Japanese-exclusive Treasure Rares", "Treasure Rares", "Anime 25th leader parallels", "Leader alternate arts", "Alternate arts", "Secret Rares"];
const PR_LANG = ["English", "English (Asia)", "Japanese", "Simplified Chinese"];
const PR_HEADS = ["English promos", "Japanese serial promos", "Japanese promos", "Simplified Chinese promos"];
const SERIAL_ORDER = ["zoro-op12-020-serial", "luffy-st01-001-serial-2023", "luffy-eb04-061-serial-2627", "luffy-op07-109-serial-cs2526", "ace-op07-119-serial-s1", "shanks-st01-120-serial", "nami-op08-106-serial-cs2627", "yamato-eb02-006-serial"];

/**
 * Each card appears once in a section. A card handed out in two seasons sits
 * in the season it first appeared in; the later season's folder says so.
 * Cards named by `everySeason` are the exception: they stay in every folder.
 */
function oncePerSection(folders: Folder[], everySeason: (id: string) => boolean = () => false): Folder[] {
  // The catalog lists a section's seasons newest first, so walking it backwards
  // visits them in the order they happened.
  const order = folders.map((f) => ({ f })).reverse();
  const seen = new Set<string>();
  const home = new Map<string, string>();
  for (const { f } of order) {
    const own: string[] = [];
    const elsewhere = new Set<string>();
    for (const id of f.cards) {
      if (everySeason(id)) { own.push(id); continue; }
      if (seen.has(id)) { elsewhere.add(home.get(id)!); continue; }
      seen.add(id); home.set(id, f.name); own.push(id);
    }
    if (elsewhere.size) {
      const where = [...elsewhere].join(" and ");
      const n = f.cards.length - own.length;
      f.note = own.length
        ? `${n} more ${n === 1 ? "card was" : "cards were"} also awarded here. ${n === 1 ? "It is" : "They are"} listed once, under ${where}.`
        : `This season awards the same ${n === 1 ? "card" : `${n} cards`} as ${where}. ${n === 1 ? "It is" : "They are"} listed there.`;
    }
    f.cards = own;
  }
  return folders;
}

export function sectionModel(tab: string): SectionModel {
  const s = SECTIONS[tab];
  const known = (ids: string[]) => ids.filter((id) => CARDS[id]);
  const byPop = (a: string, b: string) => popKey(CARDS[a]) - popKey(CARDS[b]) || CARDS[a].name.localeCompare(CARDS[b].name);

  let folders: Folder[] = s.categories.map((c) => {
    let cards = known(c.cards ?? []);
    if (tab === "serials") cards = [...cards].sort((a, b) => popKey(CARDS[a]) - popKey(CARDS[b]));
    if (s.byArtist) cards = [...cards].sort(byPop);
    return { name: c.name, group: c.group || undefined, blurb: c.blurb || undefined, note: !cards.length ? c.note || "Cards for this section are coming." : undefined, cards, date: folderDate(cards), ranked: !!s.byArtist };
  });
  // National Finals: the podium trophy cards are shown under every season that awarded them.
  // The CS Set and Browse views are single lists, so there each one still appears once.
  if (!s.byArtist) folders = oncePerSection(folders, tab === "nationals" ? (id) => CARDS[id].kind === "trophy" : undefined);
  // In Treasure Cup the uncut sheets always come first.
  if (tab === "treasure") folders = [...folders.filter((f) => /^uncut sheets?/i.test(f.name)), ...folders.filter((f) => !/^uncut sheets?/i.test(f.name))];

  const all = [...new Set(s.categories.flatMap((c) => known(c.cards ?? [])))];

  // CS Set view: regrouped by placement, with cards from the same pack kept together.
  let csFolders: Folder[] = [];
  if (CSSET_TABS.has(tab)) {
    const ordered = all.filter((id) => !CARDS[id].serial || CARDS[id].kind === "trophy");
    csFolders = CS_GROUPS.map((g) => {
      const cards = ordered.filter((id) => (g.kind ? CARDS[id].kind === g.kind : CARDS[id].kind !== "sheet" && (g.match ?? [g.key]).includes(CARDS[id].place ?? "")));
      const folder: Folder = { name: g.title, blurb: g.blurb, cards, date: folderDate(cards) };
      if (cards.some((id) => CARDS[id].fromSet)) {
        const packs: Pack[] = [...SETS].reverse()
          .filter((S) => S.tab === tab && cards.some((id) => CARDS[id].fromSet === S.name))
          .map((S) => ({ name: S.name, meta: `${S.season} · ${S.distributed.replace(/ \(in progress\)/, "")}`, cards: cards.filter((id) => CARDS[id].fromSet === S.name) }));
        const loose = cards.filter((id) => !CARDS[id].fromSet);
        if (loose.length) packs.unshift({ name: `Individual ${g.key} prize cards`, meta: "Awarded on their own, not in a set", cards: loose });
        folder.packs = packs.filter((p) => p.cards.length);
      }
      return folder;
    }).filter((f) => f.cards.length);
  }

  // Browse view: one flat list, grouped by placement (or rarity, or language).
  const browse: BrowseGroup[] = [];
  let browseNote = "";
  if (VIEW_TABS.has(tab)) {
    const index = new Map(all.map((id, i) => [id, i]));
    const podium = tab === "nationals";
    const rank = (id: string) =>
      tab === "promos" ? Math.max(0, PR_LANG.indexOf(CARDS[id].language ?? "")) : tab === "storecs" ? 0 : tab === "mainsets" ? BROWSE_MS[CARDS[id].place ?? ""] ?? 3
        // National Finals: the podium trophies come first, then the Winner card sets, then 2nd and 3rd place.
        : podium && groupRank(CARDS[id]) === 0 && CARDS[id].fromSet ? 0.5 : groupRank(CARDS[id]);
    const skey = (id: string) => {
      if (tab !== "serials") return 0;
      const p = popKey(CARDS[id]);
      const t = SERIAL_ORDER.indexOf(id);
      return (p === Infinity ? 1e12 : p * 100) + (t < 0 ? 99 : t);
    };
    const head = (r: number) =>
      podium && r === 0 ? "Champion cards" : podium && r === 0.5 ? "Winner sets" : tab === "promos" ? PR_HEADS[r] ?? "Other promos" : tab === "mainsets" ? BROWSE_MS_HEADS[r] ?? "Other" : r === 3.5 ? "Serial-numbered cards" : CS_GROUPS[Math.floor(r)]?.title ?? "Other cards";
    const sorted = [...all].sort((a, b) => rank(a) - rank(b) || skey(a) - skey(b) || index.get(a)! - index.get(b)!);
    let last: number | null = null;
    for (const id of sorted) {
      const r = rank(id);
      if (r !== last) { browse.push({ title: head(r), cards: [] }); last = r; }
      browse[browse.length - 1].cards.push(id);
    }
    browseNote = tab === "mainsets"
      ? `Every chase pull in the main booster line, ${all.length} in all, grouped by rarity: Crew alternate arts, Special Mangas, SSPs and Manga Rares first, then the special parallels, SP Cards, the language-exclusive Treasure Rares and the English Treasure Rares, then the leader alternate arts, the alternate arts and the Secret Rares, newest set first inside each group.`
      : podium
      ? `Every card in this section, ${all.length} in all, laid out by placement: the champion trophy cards first, then the Winner card sets, 2nd and 3rd place, Top 8, Top 16 and so on, with sheets and packs at the end.`
      : `Every card in this section, ${all.length} in all, laid out by placement: champions first, then 2nd and 3rd place, Top 4, Top 8, Top 16, Top 32 / Finalist, Top 64 and so on, with sheets and packs at the end.`;
  }

  const views: SectionModel["views"] = !VIEW_TABS.has(tab) ? ["season"] : CSSET_TABS.has(tab) ? ["season", "csset", "browse"] : ["season", "browse"];
  return {
    tab, title: s.title, blurb: s.blurb, views,
    seasonLabel: tab === "mainsets" ? "Set view" : "Season view",
    sortable: VIEW_TABS.has(tab) && folders.length > 1,
    filterable: !!s.byArtist,
    folders, csFolders, browse, browseNote, total: all.length, tiles: tilesFor(all),
  };
}

/** The Character Index: one folder per character, rarest first, with booster pulls and promos underneath. */
export function characterModel(): SectionModel {
  const s = SECTIONS.characters;
  const list = characters();
  const ids = new Set<string>();
  const folders: Folder[] = list.map((ch) => {
    ch.ranked.forEach((id) => ids.add(id));
    ch.extra.forEach((id) => ids.add(id));
    return {
      name: ch.name, blurb: ch.blurb || undefined, cards: ch.ranked, date: null, ranked: true,
      // The same two numbers the home page shows: every card of the character, and how many are championship cards.
      countLabel: ch.extra.length ? `${ch.ranked.length + ch.extra.length} cards · ${ch.ranked.length} championship` : undefined,
      note: !ch.ranked.length ? "No championship cards with a documented population yet." : undefined,
      extra: ch.extra.length ? { name: "Main series and Iconic promos", meta: "Booster pulls and handed-out promos, rarest tier first. Bandai publishes no count for these.", cards: ch.extra } : undefined,
    };
  });
  return {
    tab: "characters", title: s.title, blurb: s.blurb, views: ["season"], seasonLabel: "", sortable: false, filterable: true,
    folders, csFolders: [], browse: [], browseNote: "", total: ids.size, tiles: tilesFor(ids),
  };
}

// Cards that trade places in a set's folder on the Events page, so a chosen one lands in the five on show.
const EVENT_SWAPS: Record<string, [string, string]> = {
  "/event/cs-25-26-winner-card-set-1/": ["perona-op10-092-champion", "tony-tony-chopper-op07-066-champion"],
};

// Sets shown on the Events page with only some of their cards: the first World Final shows its three podium trophies, not the DON!! card.
const EVENT_ONLY: Record<string, string[]> = {
  "/event/championship-2023-world-final-march-3-2024/": ["Champion", "2nd Place", "3rd Place"],
};

/** The Events page: one set shown per section, like a character's folder, with a link to the rest. */
export function eventModel(): SectionModel {
  const bySlug = new Map(Object.entries(CARD_SLUGS).map(([id, slug]) => [slug, id]));
  const ids = new Set<string>();
  const folders: Folder[] = eventSections().sections.map((s) => {
    const swap = EVENT_SWAPS[s.preview.href];
    const slugs = swap ? s.slugs.map((x) => (x === swap[0] ? swap[1] : x === swap[1] ? swap[0] : x)) : s.slugs;
    const only = EVENT_ONLY[s.preview.href];
    const cards = slugs.map((slug) => bySlug.get(slug)).filter((id): id is string => !!id && !!CARDS[id] && (!only || only.includes(CARDS[id].place ?? "")));
    cards.forEach((id) => ids.add(id));
    return {
      name: s.preview.name, group: `${s.title} (${eventGroups(s).total})`, cards, date: null,
      links: [
        ...(eventGroups(s).total > 1 ? [{ href: `/events/${s.slug}/`, label: `All ${s.title} sets`, primary: true }] : []),
        { href: s.preview.href, label: "View this set" },
      ],
    };
  });
  const tiles = tilesFor(ids);
  // No season filter here: each folder is a single set.
  for (const t of Object.values(tiles)) delete t.sn;
  return {
    tab: "events", title: "", blurb: "", views: ["season"], seasonLabel: "", sortable: false, filterable: false,
    folders, csFolders: [], browse: [], browseNote: "", total: ids.size, tiles,
  };
}
