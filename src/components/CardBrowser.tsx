import * as React from "react";
import { ArrowUpDown, Search, SlidersHorizontal, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

export type BrowseCard = { n: string; no: string; t: string; s: string; i: string; p: string; k: number | null; g: string[]; d: number | null; l: string; a: string; sn: string; al: string; /** main series set, e.g. OP-05 */ m: string };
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
type Kind = "champ" | "main" | "promos";
const kindOf = (c: BrowseCard): Kind => (isChamp(c) ? "champ" : c.g.includes("mainsets") ? "main" : "promos");
const KINDS: [Kind, string][] = [["champ", "Championship cards"], ["promos", "Iconic promos"], ["main", "Main series"]];

export default function CardBrowser({ cards, series, mainSets, seasons, tiers, languages }: { cards: BrowseCard[]; series: Option[]; mainSets: Option[]; seasons: Option[]; tiers: Option[]; languages: Option[] }) {
  const [query, setQuery] = React.useState("");
  const [pickSeries, setPickSeries] = React.useState<string[]>([]);
  const [pickTiers, setPickTiers] = React.useState<string[]>([]);
  const [pickSeasons, setPickSeasons] = React.useState<string[]>([]);
  const [pickKinds, setPickKinds] = React.useState<string[]>([]);
  const [pickSets, setPickSets] = React.useState<string[]>([]);
  const [pickLangs, setPickLangs] = React.useState<string[]>([]);
  const [sort, setSort] = React.useState<Sort>("rarest");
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
    else if (kind) setPickKinds(kind.split(",").filter((k) => k === "main" || k === "promos" || k === "champ"));
    const ms = params.get("set");
    if (ms) setPickSets(ms.split(","));
    const sn = params.get("season");
    if (sn) setPickSeasons(sn.split(","));
    setReady(true);
  }, []);
  React.useEffect(() => setShown(PAGE), [query, pickSeries, pickSeasons, pickTiers, pickLangs, pickKinds, pickSets, sort]);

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
    return out;
  }, [cards, query, pickSeries, pickSeasons, pickTiers, pickLangs, pickKinds, pickSets, sort]);

  const kindCount = React.useMemo(() => { const n = { champ: 0, main: 0, promos: 0 }; for (const c of cards) n[kindOf(c)]++; return n; }, [cards]);
  const toggle = (set: React.Dispatch<React.SetStateAction<string[]>>, v: string) =>
    set((cur) => (cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]));
  const active = [
    ...pickSeries.map((v) => ({ v, label: series.find((s) => s.value === v)?.label ?? v, off: () => toggle(setPickSeries, v) })),
    ...pickSets.map((v) => ({ v, label: mainSets.find((s) => s.value === v)?.label ?? v, off: () => toggle(setPickSets, v) })),
    ...pickSeasons.map((v) => ({ v, label: v + " season", off: () => toggle(setPickSeasons, v) })),
    ...pickTiers.map((v) => ({ v, label: v, off: () => toggle(setPickTiers, v) })),
    ...pickLangs.map((v) => ({ v, label: v, off: () => toggle(setPickLangs, v) })),
  ];
  // Before the script has run, show everything so the page works without it.
  const visible = ready ? list.slice(0, shown) : list;

  const group = (title: string, options: Option[], picked: string[], set: React.Dispatch<React.SetStateAction<string[]>>) => (
    <fieldset>
      <legend className="label-caps mb-2.5">{title}</legend>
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
    </fieldset>
  );

  const search = (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-[15px] -translate-y-1/2 text-muted-foreground" />
      <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name, number or illustrator" aria-label="Filter cards" className="h-11 rounded-full pl-9 lg:h-9" />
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
      {group("Series", series, pickSeries, setPickSeries)}
      {group("Main series set", mainSets, pickSets, setPickSets)}
      {group("Season handed out", seasons, pickSeasons, setPickSeasons)}
      {group("Tier", tiers, pickTiers, setPickTiers)}
      {group("Language", languages, pickLangs, setPickLangs)}
    </>
  );
  const picked = active.length + pickKinds.length;
  const clearAll = () => { setPickSeries([]); setPickSets([]); setPickSeasons([]); setPickTiers([]); setPickLangs([]); setPickKinds([]); };
  // Pull the drawer down by its handle to close it.
  const dragStart = (e: React.TouchEvent) => { dragFrom.current = e.touches[0].clientY; };
  const dragMove = (e: React.TouchEvent) => { if (dragFrom.current !== null) setDrag(Math.max(0, e.touches[0].clientY - dragFrom.current)); };
  const dragEnd = () => { if (drag > 90) setFiltersOpen(false); dragFrom.current = null; setDrag(0); };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-[18px] pb-20 pt-6 lg:grid-cols-[240px_minmax(0,1fr)] lg:pb-0">
      {/* Wide screens: the filters sit in a panel beside the cards. */}
      <aside className="hidden space-y-6 rounded-[20px] border border-border bg-card p-[18px] lg:sticky lg:top-[76px] lg:block lg:max-h-[calc(100vh-96px)] lg:overflow-y-auto">
        <h2 className="flex items-center gap-2 text-[19px] font-semibold tracking-[-0.02em]"><SlidersHorizontal className="size-[17px]" />Search filters</h2>
        {search}
        {kinds}
        {groups}
      </aside>

      {/* Phones and tablets: the search stays on the page, the filters open in a drawer from the bottom edge. */}
      <div className="lg:hidden">{search}</div>
      <Sheet open={filtersOpen} onOpenChange={setFiltersOpen}>
        <SheetTrigger asChild>
          <button type="button" className="fixed bottom-[calc(16px+env(safe-area-inset-bottom))] left-1/2 z-40 inline-flex h-12 -translate-x-1/2 items-center gap-2 rounded-full bg-foreground px-6 text-[15px] font-semibold text-background shadow-[0_8px_30px_rgba(0,0,0,.6)] ring-1 ring-black/10 active:scale-[0.97] lg:hidden">
            <SlidersHorizontal className="size-4" />
            Filters
            {picked > 0 && <span className="num grid h-5 min-w-5 place-items-center rounded-full bg-background px-1.5 text-[11px] font-semibold text-foreground">{picked}</span>}
          </button>
        </SheetTrigger>
        <SheetContent side="bottom" showCloseButton={false} aria-describedby={undefined}
          style={{ transform: drag ? `translateY(${drag}px)` : undefined, transition: drag ? "none" : undefined }}
          className="max-h-[86dvh] gap-0 rounded-t-[28px] border-t border-border bg-card p-0 sm:mx-auto sm:max-w-xl sm:border-x lg:hidden">
          <div className="shrink-0 touch-none" onTouchStart={dragStart} onTouchMove={dragMove} onTouchEnd={dragEnd}>
            <div className="mx-auto mt-2.5 h-1.5 w-10 rounded-full bg-white/25" />
            <div className="flex items-center justify-between px-5 pb-3 pt-3">
              <SheetTitle className="text-lg font-semibold tracking-[-0.02em]">Search filters</SheetTitle>
              <button type="button" onClick={clearAll} disabled={!picked} className="text-[13px] font-medium text-muted-foreground hover:text-foreground disabled:opacity-40">Clear all</button>
            </div>
          </div>
          <div className="min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain border-t border-border px-5 py-5">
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
          <span className="flex-1" />
          <div className="flex min-w-0 max-w-full items-center gap-2.5">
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

        {list.length === 0 ? (
          <p className="py-20 text-center text-subtle">No cards match those filters.</p>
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
                      <b className="block truncate font-medium">{c.n}</b>
                      <small className="block truncate text-xs text-subtle"><span className="num">{c.no}</span> · {c.t}</small>
                    </div>
                    <span className="num shrink-0 text-[13px] font-medium">{c.k === null ? "—" : c.p}</span>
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
