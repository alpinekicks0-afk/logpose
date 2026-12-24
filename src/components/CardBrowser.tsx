import * as React from "react";
import { ArrowUpDown, ChevronDown, Download, LayoutGrid, Rows3, Search, SlidersHorizontal, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { popHint } from "@/lib/site";

export type BrowseCard = { n: string; no: string; t: string; s: string; i: string; p: string; k: number | null; g: string[]; d: number | null; l: string; a: string; sn: string; al: string; /** main series set, e.g. OP-05 */ m: string; /** an uncut sheet */ sh?: boolean };
type Option = { value: string; label: string; count: number; /** a small heading shown above the first option of each group */ group?: string };

const PAGE = 60;
type Sort = "rarest" | "common" | "new" | "old" | "name" | "number";
const SORTS: [Sort, string][] = [["rarest", "Rarest"], ["common", "Most copies"], ["new", "Newest"], ["old", "Oldest"], ["name", "A to Z"], ["number", "Number"]];

/** The filterable grid on /cards/. Every card is in the page's HTML; this only hides and sorts. */
// A Championship card is one in any tournament section; everything else is a booster pull or a promo.
const CHAMP = ["worlds", "nationals", "regionals", "treasure", "special", "storecs"];
// Serialized cards that were Championship prizes but sit in no tournament section of their own.
// Named one by one on purpose: no other card moves with them.
const CHAMP_ALSO = new Set([
  "roronoa-zoro-op12-020-serial", "monkey-d-luffy-eb04-061", "monkey-d-luffy-op07-109-serial", "portgas-d-ace-op07-119",
  "shanks-st01-120", "nami-op08-106-serial", "yamato-eb02-006",
]);
const isChamp = (c: BrowseCard) => CHAMP_ALSO.has(c.s) || CHAMP.some((s) => c.g.includes(s));
// The three broad kinds: a Championship prize, a booster pull from the main series, or a promo.
type Kind = "champ" | "main" | "promos" | "sheet";
const kindOf = (c: BrowseCard): Kind => (c.sh ? "sheet" : isChamp(c) ? "champ" : c.g.includes("mainsets") ? "main" : "promos");
const KINDS: [Kind, string][] = [["champ", "Championship cards"], ["promos", "Iconic promos"], ["main", "Main series"], ["sheet", "Uncut sheets"]];
const KIND_NAME = Object.fromEntries(KINDS) as Record<Kind, string>;
const SERIES_NAME: Record<string, string> = { worlds: "World Finals", nationals: "National Finals", regionals: "Regionals", treasure: "Treasure Cup", serials: "Serialized", special: "Special Tournaments", storecs: "Store Championship", mainsets: "Main series", promos: "Iconic promos" };
const csvCell = (v: string) => (/[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v);

export default function CardBrowser({ cards, series, mainSets, seasons, tiers, languages }: { cards: BrowseCard[]; series: Option[]; mainSets: Option[]; seasons: Option[]; tiers: Option[]; languages: Option[] }) {
  const [query, setQuery] = React.useState("");
  const [pickSeries, setPickSeries] = React.useState<string[]>([]);
  const [pickTiers, setPickTiers] = React.useState<string[]>([]);
  const [pickSeasons, setPickSeasons] = React.useState<string[]>([]);
  const [pickKinds, setPickKinds] = React.useState<string[]>([]);
  const [pickSets, setPickSets] = React.useState<string[]>([]);
  const [pickLangs, setPickLangs] = React.useState<string[]>([]);
  const [sort, setSort] = React.useState<Sort>("rarest");
  const [layout, setLayout] = React.useState<"grid" | "table">("grid");
  // "One per character": only the first card of each character in the current order, so one name does not fill the screen.
  const [onePer, setOnePer] = React.useState(false);
  const [shown, setShown] = React.useState(PAGE);
  const [ready, setReady] = React.useState(false);
  const [filtersOpen, setFiltersOpen] = React.useState(false);
  const [drag, setDrag] = React.useState(0);
  const dragFrom = React.useRef<number | null>(null);

  React.useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setQuery(params.get("q") ?? "");
    const s = params.get("series");
    if (s) setPickSeries(s.split(","));
    // A link from a championship section (World Finals, Regionals...) also ticks Championship cards.
    const kind = params.get("kind");
    if (kind === "champ" || (s && !kind && s.split(",").every((v) => CHAMP.includes(v)))) setPickKinds(["champ"]);
    // Main Series and Iconic Promos links tick their own kind.
    else if (kind === "other") setPickKinds(["main", "promos"]);
    else if (kind) setPickKinds(kind.split(",").filter((k) => k === "main" || k === "promos" || k === "champ" || k === "sheet"));
    const ms = params.get("set");
    if (ms) setPickSets(ms.split(","));
    const sn = params.get("season");
    if (sn) setPickSeasons(sn.split(","));
    setReady(true);
  }, []);
  React.useEffect(() => setShown(PAGE), [query, pickSeries, pickSeasons, pickTiers, pickLangs, pickKinds, pickSets, sort, onePer]);

  const list = React.useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const out = cards.filter((c) => {
      if (pickSeries.length && !pickSeries.some((s) => c.g.includes(s))) return false;
      if (pickSets.length && !pickSets.includes(c.m)) return false;
      if (pickSeasons.length && !pickSeasons.includes(c.sn)) return false;
      if (pickTiers.length && !pickTiers.includes(c.t)) return false;
      if (pickLangs.length && !pickLangs.includes(c.l)) return false;
      // With none ticked, every card shows.
      if (pickKinds.length && !pickKinds.includes(kindOf(c))) return false;
      if (!words.length) return true;
      const hay = (c.n + " " + c.no + " " + c.t + " " + c.a + " " + c.al + " " + c.no.replace(/-/g, "")).toLowerCase();
      return words.every((w) => hay.includes(w));
    });
    if (sort === "name") out.sort((a, b) => a.n.localeCompare(b.n) || a.no.localeCompare(b.no));
    else if (sort === "number") out.sort((a, b) => a.no.localeCompare(b.no) || a.n.localeCompare(b.n));
    else if (sort === "common") out.sort((a, b) => (b.k ?? -1) - (a.k ?? -1) || a.n.localeCompare(b.n));
    else if (sort === "new" || sort === "old") {
      const dir = sort === "new" ? -1 : 1;
      // Cards with no published release date sit at the end either way.
      out.sort((a, b) => (a.d === null ? (b.d === null ? 0 : 1) : b.d === null ? -1 : (a.d - b.d) * dir) || a.n.localeCompare(b.n));
    }
    if (!onePer) return out;
    const seen = new Set<string>();
    return out.filter((c) => (seen.has(c.n) ? false : (seen.add(c.n), true)));
  }, [cards, query, pickSeries, pickSeasons, pickTiers, pickLangs, pickKinds, pickSets, sort, onePer]);

  const kindCount = React.useMemo(() => { const n = { champ: 0, main: 0, promos: 0, sheet: 0 }; for (const c of cards) n[kindOf(c)]++; return n; }, [cards]);
  const toggle = (set: React.Dispatch<React.SetStateAction<string[]>>, v: string) =>
    set((cur) => (cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]));
  const active = [
    ...pickKinds.map((v) => ({ v: "kind:" + v, label: KIND_NAME[v as Kind] ?? v, off: () => toggle(setPickKinds, v) })),
    ...pickSeries.map((v) => ({ v, label: series.find((s) => s.value === v)?.label ?? v, off: () => toggle(setPickSeries, v) })),
    ...pickSets.map((v) => ({ v, label: mainSets.find((s) => s.value === v)?.label ?? v, off: () => toggle(setPickSets, v) })),
    ...pickSeasons.map((v) => ({ v, label: v + " season", off: () => toggle(setPickSeasons, v) })),
    ...pickTiers.map((v) => ({ v, label: tiers.find((t) => t.value === v)?.label ?? v, off: () => toggle(setPickTiers, v) })),
    ...pickLangs.map((v) => ({ v, label: v, off: () => toggle(setPickLangs, v) })),
  ];
  // Before the script has run, show everything so the page works without it.
  const visible = ready ? list.slice(0, shown) : list;

  // Each group is folded shut until opened; a group with something ticked starts open.
  const group = (title: string, options: Option[], picked: string[], set: React.Dispatch<React.SetStateAction<string[]>>) => (
    <details className="group/f border-t border-border pt-3" open={picked.length > 0 || undefined}>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 [&::-webkit-details-marker]:hidden">
        <span className="label-caps">{title}{picked.length > 0 && <span className="num ml-1.5 normal-case tracking-normal text-foreground">({picked.length})</span>}</span>
        <ChevronDown className="size-4 text-muted-foreground transition-transform group-open/f:rotate-180" />
      </summary>
      <div className="pt-2">
      {options.map((o, i) => (
        <React.Fragment key={o.value}>
          {o.group && o.group !== options[i - 1]?.group && <p className={"pb-1 text-xs text-subtle" + (i ? " pt-3" : "")}>{o.group}</p>}
          <label className="flex cursor-pointer items-center gap-2.5 py-2.5 text-[15px] text-neutral-300 hover:text-foreground lg:py-[5px] lg:text-[13.5px]">
            <Checkbox checked={picked.includes(o.value)} onCheckedChange={() => toggle(set, o.value)} />
            <span className="min-w-0 flex-1 truncate">{o.label}</span>
            <span className="num text-xs text-subtle">{o.count}</span>
          </label>
        </React.Fragment>
      ))}
      </div>
    </details>
  );

  const search = (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-[15px] -translate-y-1/2 text-muted-foreground" />
      <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name or number" aria-label="Filter cards" className="h-11 rounded-full pl-9 lg:h-9" />
    </div>
  );
  const kindRow = (kind: Kind, label: string) => (
    <label key={kind} className="flex cursor-pointer items-center gap-2.5 py-1 text-[15px] text-neutral-300 lg:py-0 lg:text-[13.5px]">
      <Checkbox checked={pickKinds.includes(kind)} onCheckedChange={() => toggle(setPickKinds, kind)} />
      <span className="flex-1">{label}</span>
      <span className="num text-xs text-subtle">{kindCount[kind]}</span>
    </label>
  );
  const kinds = (
    <div className="space-y-3">
      {KINDS.map(([kind, label]) => kindRow(kind, label))}
    </div>
  );
  const groups = (
    <>
      {group("Championship series", series, pickSeries, setPickSeries)}
      {group("Main series set", mainSets, pickSets, setPickSets)}
      {group("Season handed out", seasons, pickSeasons, setPickSeasons)}
      {group("Rarity tier", tiers, pickTiers, setPickTiers)}
      {group("Language", languages, pickLangs, setPickLangs)}
    </>
  );
  const picked = active.length;
  const exportCsv = () => {
    const rows = [["Name", "Number", "Tier", "Season", "Series", "Language", "Documented copies", "Page"], ...list.map((c) => [c.n, c.no, c.t, c.sn, c.g.map((g) => SERIES_NAME[g] ?? g).join("; "), c.l, c.k === null ? "" : c.p, `https://logpose.cards/card/${c.s}/`])];
    const url = URL.createObjectURL(new Blob([rows.map((r) => r.map(csvCell).join(",")).join("\n")], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url; a.download = "logpose-cards.csv"; a.click();
    URL.revokeObjectURL(url);
  };
  const seg = (on: boolean) => "inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium transition-colors lg:h-7 " + (on ? "bg-background text-foreground ring-1 ring-border" : "text-muted-foreground hover:text-foreground");
  const clearAll = () => { setPickSeries([]); setPickSets([]); setPickSeasons([]); setPickTiers([]); setPickLangs([]); setPickKinds([]); };
  // Pull the drawer down by its handle to close it.
  const dragStart = (e: React.TouchEvent) => { dragFrom.current = e.touches[0].clientY; };
  const dragMove = (e: React.TouchEvent) => { if (dragFrom.current !== null) setDrag(Math.max(0, e.touches[0].clientY - dragFrom.current)); };
  const dragEnd = () => { if (drag > 90) setFiltersOpen(false); dragFrom.current = null; setDrag(0); };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-[18px] pt-6 lg:grid-cols-[260px_minmax(0,1fr)]">
      {/* Wide screens: the filters sit in a panel beside the cards. */}
      <aside className="hidden space-y-4 rounded-[20px] border border-border bg-card p-[18px] lg:sticky lg:top-[76px] lg:block lg:max-h-[calc(100vh-96px)] lg:overflow-y-auto">
        <h2 className="flex items-center gap-2 text-[19px] font-semibold tracking-[-0.02em]"><SlidersHorizontal className="size-[17px]" />Search filters</h2>
        {search}
        {kinds}
        {groups}
      </aside>

      {/* Phones and tablets: the search stays on the page, the filters open in a drawer from the bottom edge. */}
      <div className="lg:hidden">{search}</div>
      <Sheet open={filtersOpen} onOpenChange={setFiltersOpen}>
        <div className="sticky top-[57px] z-30 -mx-4 -mt-2 flex items-center gap-2 border-b border-border bg-background/95 px-4 py-2 backdrop-blur sm:-mx-6 sm:px-6 lg:hidden">
          <SheetTrigger asChild>
            <button type="button" className="inline-flex h-9 shrink-0 items-center gap-2 rounded-full bg-foreground px-4 text-[14px] font-semibold text-background active:scale-[0.97]">
              <SlidersHorizontal className="size-4" />
              Filters
              {picked > 0 && <span className="num grid h-5 min-w-5 place-items-center rounded-full bg-background px-1.5 text-[11px] font-semibold text-foreground">{picked}</span>}
            </button>
          </SheetTrigger>
          <label className="flex min-w-0 flex-1 items-center gap-2 text-[13px] text-muted-foreground">
            <span className="shrink-0">Sort</span>
            <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort cards" className="h-9 min-w-0 flex-1 rounded-full border border-input bg-background px-3 text-[14px] font-medium text-foreground">
              {SORTS.map(([k, text]) => <option key={k} value={k}>{text}</option>)}
            </select>
          </label>
        </div>
        <SheetContent side="bottom" showCloseButton={false} aria-describedby={undefined}
          style={{ transform: drag ? `translateY(${drag}px)` : undefined, transition: drag ? "none" : undefined }}
          className="max-h-[86dvh] gap-0 overflow-x-hidden rounded-t-[28px] border-t border-border bg-card p-0 sm:mx-auto sm:max-w-xl sm:border-x lg:hidden">
          <div className="shrink-0 touch-none" onTouchStart={dragStart} onTouchMove={dragMove} onTouchEnd={dragEnd}>
            <div className="mx-auto mt-2.5 h-1.5 w-10 rounded-full bg-white/25" />
            <div className="flex items-center justify-between px-5 pb-3 pt-3">
              <SheetTitle className="text-lg font-semibold tracking-[-0.02em]">Search filters</SheetTitle>
              <button type="button" onClick={clearAll} disabled={!picked} className="text-[13px] font-medium text-muted-foreground hover:text-foreground disabled:opacity-40">Clear all</button>
            </div>
          </div>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overflow-x-hidden overscroll-contain border-t border-border px-5 py-5">
            {kinds}
            {groups}
          </div>
          <div className="shrink-0 border-t border-border px-5 pb-[calc(14px+env(safe-area-inset-bottom))] pt-3.5">
            <button type="button" onClick={() => setFiltersOpen(false)} className="h-12 w-full rounded-full bg-foreground text-[15px] font-semibold text-background active:scale-[0.99]">
              Show {list.length.toLocaleString("en-US")} {list.length === 1 ? "card" : "cards"}
            </button>
          </div>
        </SheetContent>
      </Sheet>

      <div>
        <div className="mb-3 flex flex-wrap items-center gap-1.5">
          <span className="mr-1.5 text-muted-foreground"><span className="num">{list.length}</span> cards</span>
          {active.map((a) => (
            <Badge key={a.v} variant="outline" asChild>
              <button type="button" onClick={a.off} className="cursor-pointer gap-1 rounded-full font-normal">
                {a.label}
                <X className="size-3" />
              </button>
            </Badge>
          ))}
          {picked > 1 && <button type="button" onClick={clearAll} className="ml-1 text-[13px] text-muted-foreground underline underline-offset-4 hover:text-foreground">Clear all</button>}
          <span className="flex-1" />
          <div className="hidden min-w-0 max-w-full items-center gap-2.5 lg:flex">
          <h2 className="flex shrink-0 items-center gap-1.5 text-[15px] font-semibold tracking-[-0.01em]"><ArrowUpDown className="size-[15px]" />Sort by</h2>
          <div className="no-scrollbar inline-flex min-w-0 overflow-x-auto rounded-full bg-muted p-[3px]">
            {SORTS.map(([k, text]) => (
              <button key={k} type="button" aria-pressed={sort === k} onClick={() => setSort(k)}
                className={"h-8 shrink-0 whitespace-nowrap rounded-full px-3 text-[13px] font-medium transition-colors lg:h-7 " + (sort === k ? "bg-background text-foreground ring-1 ring-border" : "text-muted-foreground hover:text-foreground")}>
                {text}
              </button>
            ))}
          </div>
          </div>
        </div>

        <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
          <div className="inline-flex rounded-full bg-muted p-[3px]" role="group" aria-label="Layout">
            <button type="button" aria-pressed={layout === "grid"} onClick={() => setLayout("grid")} className={seg(layout === "grid")}><LayoutGrid className="size-3.5" />Grid</button>
            <button type="button" aria-pressed={layout === "table"} onClick={() => setLayout("table")} className={seg(layout === "table")}><Rows3 className="size-3.5" />Table</button>
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-[13.5px] text-neutral-300" title="Show only the first card of each character in the current order">
            <Checkbox checked={onePer} onCheckedChange={(v) => setOnePer(v === true)} />One card per character
          </label>
          <span className="flex-1" />
          <button type="button" onClick={exportCsv} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-input px-3 text-[13px] font-medium hover:bg-white/[0.08]"><Download className="size-3.5" />Download CSV</button>
        </div>
        <p className="mb-3 text-xs text-subtle">SAMPLE is Bandai's watermark on official images; real cards don't have it. <a className="underline underline-offset-2 hover:text-foreground" href="/glossary/">What the counts mean</a></p>

        {list.length === 0 ? (
          <p className="py-20 text-center text-subtle">No cards match those filters.</p>
        ) : layout === "table" ? (
          <div className="overflow-x-auto rounded-2xl border border-border bg-card">
            <table className="w-full min-w-[640px] border-collapse text-[13.5px]">
              <thead className="sticky top-0 bg-card text-left text-xs text-muted-foreground">
                <tr>{["Card", "Number", "Tier", "Season", "Series", "Copies"].map((h) => <th key={h} className={"whitespace-nowrap px-3.5 py-2.5 font-medium" + (h === "Copies" ? " text-right" : "")}>{h}</th>)}</tr>
              </thead>
              <tbody>
                {visible.map((c) => (
                  <tr key={c.s} className="border-t border-border hover:bg-white/[0.03]">
                    <td className="px-3.5 py-2 font-medium"><a href={`/card/${c.s}/`} className="hover:underline">{c.n}</a></td>
                    <td className="num whitespace-nowrap px-3.5 py-2 text-muted-foreground">{c.no}</td>
                    <td className="px-3.5 py-2 text-neutral-300">{c.t}</td>
                    <td className="num whitespace-nowrap px-3.5 py-2 text-muted-foreground">{c.sn}</td>
                    <td className="px-3.5 py-2 text-muted-foreground">{c.g.map((g) => SERIES_NAME[g] ?? g).join(", ")}</td>
                    <td className="num whitespace-nowrap px-3.5 py-2 text-right font-medium" title={popHint(c.k === null ? "" : c.p)}>{c.k === null ? "—" : c.p}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-3.5 xl:grid-cols-4 2xl:grid-cols-5">
            {visible.map((c) => (
              <li key={c.s}>
                <a href={`/card/${c.s}/`} className="block rounded-2xl border border-border bg-card p-2.5 transition-[border-color,transform] hover:-translate-y-0.5 hover:border-input">
                  <div className="aspect-[63/88] overflow-hidden rounded-[9px] bg-muted">
                    {c.i && <img src={"/" + c.i} alt={`${c.n} ${c.no}`} loading="lazy" decoding="async" className="size-full object-cover" />}
                  </div>
                  <div className="flex items-start justify-between gap-2 px-0.5 pb-0.5 pt-2.5">
                    <div className="min-w-0">
                      <b className="line-clamp-2 block font-medium leading-snug">{c.n}</b>
                      <small className="num mt-0.5 block truncate text-[12.5px] text-muted-foreground">{c.no}</small>
                      {c.t && <small className="line-clamp-2 block text-[12.5px] leading-snug text-muted-foreground">{c.t}</small>}
                    </div>
                    <span className="num shrink-0 text-[13px] font-medium" title={popHint(c.k === null ? "" : c.p)}>{c.k === null ? "—" : c.p}</span>
                  </div>
                </a>
              </li>
            ))}
          </ul>
        )}
        {ready && shown < list.length && (
          <div className="flex justify-center pt-8">
            <Button variant="outline" className="rounded-full" onClick={() => setShown((n) => n + PAGE * 2)}>
              Show more ({list.length - shown} left)
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
