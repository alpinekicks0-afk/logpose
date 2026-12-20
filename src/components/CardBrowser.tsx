import * as React from "react";
import { Search, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";

export type BrowseCard = { n: string; no: string; t: string; s: string; i: string; p: string; k: number | null; g: string[]; d: number | null; l: string; a: string; sn: string; al: string };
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

export default function CardBrowser({ cards, series, seasons, tiers, languages }: { cards: BrowseCard[]; series: Option[]; seasons: Option[]; tiers: Option[]; languages: Option[] }) {
  const [query, setQuery] = React.useState("");
  const [pickSeries, setPickSeries] = React.useState<string[]>([]);
  const [pickTiers, setPickTiers] = React.useState<string[]>([]);
  const [pickSeasons, setPickSeasons] = React.useState<string[]>([]);
  // The two broad kinds of card: handed out at Championship tournaments, or a booster pull or promo.
  const [champ, setChamp] = React.useState(false);
  const [other, setOther] = React.useState(false);
  const [pickLangs, setPickLangs] = React.useState<string[]>([]);
  const [sort, setSort] = React.useState<Sort>("rarest");
  const [shown, setShown] = React.useState(PAGE);
  const [ready, setReady] = React.useState(false);
  const [filtersOpen, setFiltersOpen] = React.useState(false);

  React.useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setQuery(params.get("q") ?? "");
    const s = params.get("series");
    if (s) setPickSeries(s.split(","));
    const sn = params.get("season");
    if (sn) setPickSeasons(sn.split(","));
    setReady(true);
  }, []);
  React.useEffect(() => setShown(PAGE), [query, pickSeries, pickSeasons, pickTiers, pickLangs, champ, other, sort]);

  const list = React.useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const out = cards.filter((c) => {
      if (pickSeries.length && !pickSeries.some((s) => c.g.includes(s))) return false;
      if (pickSeasons.length && !pickSeasons.includes(c.sn)) return false;
      if (pickTiers.length && !pickTiers.includes(c.t)) return false;
      if (pickLangs.length && !pickLangs.includes(c.l)) return false;
      // With both ticked, or neither, every card shows.
      if (champ !== other && isChamp(c) !== champ) return false;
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
  }, [cards, query, pickSeries, pickSeasons, pickTiers, pickLangs, champ, other, sort]);

  const champCount = React.useMemo(() => cards.filter(isChamp).length, [cards]);
  const toggle = (set: React.Dispatch<React.SetStateAction<string[]>>, v: string) =>
    set((cur) => (cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]));
  const active = [
    ...pickSeries.map((v) => ({ v, label: series.find((s) => s.value === v)?.label ?? v, off: () => toggle(setPickSeries, v) })),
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
          <label className="flex cursor-pointer items-center gap-2.5 py-[5px] text-[13.5px] text-neutral-300 hover:text-foreground">
            <Checkbox checked={picked.includes(o.value)} onCheckedChange={() => toggle(set, o.value)} />
            <span className="min-w-0 flex-1 truncate">{o.label}</span>
            <span className="num text-xs text-subtle">{o.count}</span>
          </label>
        </React.Fragment>
      ))}
    </fieldset>
  );

  return (
    <div className="grid items-start gap-[18px] pt-6 lg:grid-cols-[240px_minmax(0,1fr)]">
      <aside className="space-y-6 rounded-[20px] border border-border bg-card p-[18px] lg:sticky lg:top-[76px] lg:max-h-[calc(100vh-96px)] lg:overflow-y-auto">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-[15px] -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name, number or illustrator" aria-label="Filter cards" className="rounded-full pl-9" />
        </div>
        <label className="flex cursor-pointer items-center gap-2.5 text-[13.5px] text-neutral-300">
          <Checkbox checked={champ} onCheckedChange={(v) => setChamp(v === true)} />
          <span className="flex-1">Championship cards</span>
          <span className="num text-xs text-subtle">{champCount}</span>
        </label>
        <label className="!mt-3 flex cursor-pointer items-center gap-2.5 text-[13.5px] text-neutral-300">
          <Checkbox checked={other} onCheckedChange={(v) => setOther(v === true)} />
          <span className="flex-1">Main series and promos</span>
          <span className="num text-xs text-subtle">{cards.length - champCount}</span>
        </label>
        <Button variant="outline" size="sm" className="w-full rounded-full lg:hidden" aria-expanded={filtersOpen} onClick={() => setFiltersOpen((v) => !v)}>
          {filtersOpen ? "Hide filters" : "Filter by series and tier"}
        </Button>
        <div className={(filtersOpen ? "" : "hidden ") + "space-y-6 lg:block"}>
          {group("Series", series, pickSeries, setPickSeries)}
          {group("Season handed out", seasons, pickSeasons, setPickSeasons)}
          {group("Tier", tiers, pickTiers, setPickTiers)}
          {group("Language", languages, pickLangs, setPickLangs)}
        </div>
      </aside>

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
          <div className="inline-flex flex-wrap rounded-full bg-muted p-[3px]">
            {SORTS.map(([k, text]) => (
              <button key={k} type="button" aria-pressed={sort === k} onClick={() => setSort(k)}
                className={"h-7 rounded-full px-3 text-[13px] font-medium transition-colors " + (sort === k ? "bg-background text-foreground ring-1 ring-border" : "text-muted-foreground hover:text-foreground")}>
                {text}
              </button>
            ))}
          </div>
        </div>

        {list.length === 0 ? (
          <p className="py-20 text-center text-subtle">No cards match those filters.</p>
        ) : (
          <ul className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 xl:grid-cols-4">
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
