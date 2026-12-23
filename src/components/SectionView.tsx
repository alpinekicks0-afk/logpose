import * as React from "react";
import { ChevronDown, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Folder, Pack, SectionModel } from "@/lib/sections";
import { Segmented, TileGrid, TILE_GRID } from "@/components/Tile";

type View = "season" | "csset" | "browse";
const store = {
  get(key: string) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key: string, value: string) { try { localStorage.setItem(key, value); } catch { /* private mode */ } },
};

/** A section of the catalog (Regionals, Main Sets, Illustrators…) with its views, sorting and folders. */
export default function SectionView({ model }: { model: SectionModel }) {
  const { tiles } = model;
  const [view, setView] = React.useState<View>("season");
  const [seasonSort, setSeasonSort] = React.useState<"new" | "old">("new");
  const [browseSort, setBrowseSort] = React.useState<"default" | "new" | "old">("default");
  const [open, setOpen] = React.useState<Set<string>>(new Set());
  const [query, setQuery] = React.useState("");
  const [season, setSeason] = React.useState("all");

  // The seasons this section's cards were first handed out in, newest first.
  const seasons = React.useMemo(() => {
    const first = new Map<string, number>();
    for (const t of Object.values(tiles)) if (t.sn) first.set(t.sn, Math.min(first.get(t.sn) ?? Infinity, t.d ?? Infinity));
    return [...first].sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0])).map(([s]) => s);
  }, [tiles]);
  const [flash, setFlash] = React.useState("");

  // Remember the view and sort order between visits, and open a folder named in the address.
  React.useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const v = (params.get("view") ?? store.get("tl-view")) as View | null;
    if (v && model.views.includes(v)) setView(v);
    if (store.get("tl-ssort") === "old") setSeasonSort("old");
    const b = store.get("tl-bsort");
    if (b === "new" || b === "old") setBrowseSort(b);
    const sn = params.get("season");
    if (sn && tiles[Object.keys(tiles).find((id) => tiles[id].sn === sn) ?? ""]) setSeason(sn);
    const target = params.get("open");
    if (target) {
      const pack = params.get("pack");
      setOpen(new Set(pack ? [target, target + "\n" + pack] : [target]));
      setFlash(pack ? target + "\n" + pack : target);
      setTimeout(() => document.querySelector("[data-flash]")?.scrollIntoView({ behavior: "smooth", block: "start" }), 80);
      setTimeout(() => setFlash(""), 2400);
    }
  }, [model.views, tiles]);

  const pickView = (v: View) => { setView(v); store.set("tl-view", v); setOpen(new Set()); };
  const toggle = (key: string, on: boolean) =>
    setOpen((cur) => { if (cur.has(key) === on) return cur; const next = new Set(cur); on ? next.add(key) : next.delete(key); return next; });

  const folders = React.useMemo(() => {
    let list: Folder[] = view === "csset" ? model.csFolders : model.folders;
    if (view === "season" && model.sortable) {
      const dir = seasonSort === "old" ? 1 : -1;
      const pinned = model.tab === "treasure" ? list.filter((f) => /^uncut sheets?/i.test(f.name)) : [];
      const rest = list.filter((f) => !pinned.includes(f)).map((f, i) => ({ f, i }));
      rest.sort((a, b) => {
        if (a.f.date === null && b.f.date === null) return a.i - b.i;
        if (a.f.date === null) return 1;
        if (b.f.date === null) return -1;
        return (a.f.date - b.f.date) * dir || a.i - b.i;
      });
      list = [...pinned, ...rest.map((x) => x.f)];
    }
    if (season !== "all") {
      // Keep only the cards first handed out that season, and drop folders left empty.
      const keep = (ids: string[]) => ids.filter((id) => tiles[id]?.sn === season);
      list = list
        .map((f) => {
          const packs = f.packs?.map((p) => ({ ...p, cards: keep(p.cards) })).filter((p) => p.cards.length);
          const extra = f.extra && keep(f.extra.cards).length ? { ...f.extra, cards: keep(f.extra.cards) } : undefined;
          return { ...f, cards: keep(f.cards), packs, extra, note: undefined };
        })
        .filter((f) => f.cards.length || f.extra);
    }
    const q = query.trim().toLowerCase();
    return q ? list.filter((f) => f.name.toLowerCase().includes(q)) : list;
  }, [model, view, seasonSort, query, season, tiles]);

  const allKeys = () => folders.flatMap((f) => [f.name, ...(f.packs ?? []).map((p) => f.name + "\n" + p.name), ...(f.extra ? [f.name + "\n" + f.extra.name] : [])]);

  const browse = React.useMemo(() => {
    const groups = season === "all" ? model.browse : model.browse.map((g) => ({ ...g, cards: g.cards.filter((id) => tiles[id]?.sn === season) })).filter((g) => g.cards.length);
    if (browseSort === "default") return groups;
    const ids = groups.flatMap((g) => g.cards);
    const index = new Map(ids.map((id, i) => [id, i]));
    const dir = browseSort === "new" ? -1 : 1;
    ids.sort((x, y) => {
      const a = tiles[x].d, b = tiles[y].d;
      if (a === null && b === null) return index.get(x)! - index.get(y)!;
      if (a === null) return 1;
      if (b === null) return -1;
      return (a - b) * dir || index.get(x)! - index.get(y)!;
    });
    return [{ title: "", cards: ids }];
  }, [model.browse, browseSort, tiles, season]);

  const viewOptions: [View, string][] = model.views.map((v) => [v, v === "season" ? model.seasonLabel : v === "csset" ? "CS Set view" : "Browse"]);
  const hasCards = folders.some((f) => f.cards.length || f.packs?.length);

  const pack = (parent: string, p: Pack, ranked?: boolean) => {
    const key = parent + "\n" + p.name;
    return (
      <FolderBox key={key} name={p.name} meta={p.meta} count={p.cards.length} covers={covers(p.cards)} open={open.has(key)} onToggle={(on) => toggle(key, on)} flash={flash === key} nested>
        <TileGrid ids={p.cards} tiles={tiles} ranked={ranked} />
      </FolderBox>
    );
  };
  const covers = (ids: string[]) => ids.map((id) => tiles[id]?.i).filter(Boolean).slice(0, 4) as string[];

  let lastGroup: string | undefined;
  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 pt-6">
        {model.views.length > 1 && <Segmented label="View" value={view} options={viewOptions} onChange={pickView} />}
        {view === "season" && model.sortable && (
          <Segmented label="Sort" value={seasonSort} options={[["new", "Newest first"], ["old", "Oldest first"]]} onChange={(v) => { setSeasonSort(v); store.set("tl-ssort", v); }} />
        )}
        {view === "browse" && (
          <Segmented label="Sort" value={browseSort} options={[["default", "Folder order"], ["new", "Release date, newest"], ["old", "Release date, oldest"]]} onChange={(v) => { setBrowseSort(v); store.set("tl-bsort", v); }} />
        )}
        {seasons.length > 1 && (
          <Segmented label="Season" value={season} options={[["all", "All"], ...seasons.map((s) => [s, s] as [string, string])]} onChange={setSeason} />
        )}
        {model.filterable && view !== "browse" && (
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-[15px] -translate-y-1/2 text-muted-foreground" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a name" aria-label="Find a folder by name" className="rounded-full pl-9" />
          </div>
        )}
        <span className="flex-1" />
        {view !== "browse" && hasCards && (
          <div className="flex gap-2">
            <Button variant="outline" size="sm" className="rounded-full" onClick={() => setOpen(new Set(allKeys()))}>Expand all</Button>
            <Button variant="outline" size="sm" className="rounded-full" onClick={() => setOpen(new Set())}>Collapse all</Button>
          </div>
        )}
      </div>

      {view === "browse" ? (
        <div className="pt-5">
          <p className="max-w-[76ch] text-muted-foreground">
            {season !== "all"
              ? `The ${browse.reduce((n, g) => n + g.cards.length, 0)} cards in this section first handed out in the ${season} season.`
              : browseSort === "default"
              ? model.browseNote
              : `Every card in this section, ${model.total} in all, in release order, ${browseSort === "new" ? "newest" : "oldest"} first. Cards with no published release date sit at the end.`}
          </p>
          {browse.map((g) => (
            <section key={g.title || "all"}>
              {g.title && <h2 className="label-caps mb-3 mt-8">{g.title} <span className="num normal-case tracking-normal">({g.cards.length})</span></h2>}
              <TileGrid ids={g.cards} tiles={tiles} className={TILE_GRID + (g.title ? "" : " mt-6")} />
            </section>
          ))}
        </div>
      ) : (
        <div className="space-y-2.5 pt-5">
          {folders.length === 0 && <p className="py-16 text-center text-subtle">{query.trim() ? `Nothing matches “${query}”.` : `No cards here were first handed out in the ${season} season.`}</p>}
          {folders.map((f) => {
            const head = f.group && f.group !== lastGroup ? f.group : null;
            lastGroup = f.group;
            return (
              <React.Fragment key={f.name}>
                {head && <h2 className="label-caps px-1 pb-1 pt-5">{head}</h2>}
                <FolderBox name={f.name} count={f.cards.length} countLabel={f.countLabel} covers={covers(f.cards.length ? f.cards : f.extra?.cards ?? [])} open={open.has(f.name)} onToggle={(on) => toggle(f.name, on)} flash={flash === f.name}
                  preview={model.tab === "characters" || model.tab === "events" ? <TileGrid ids={(f.cards.length ? f.cards : f.extra?.cards ?? []).slice(0, 6)} tiles={tiles} ranked={f.cards.length ? f.ranked : true} brief={model.tab === "characters"} className={PREVIEW_ROW} /> : undefined}>
                  {f.blurb && <p className="mb-4 max-w-[76ch] text-[13.5px] text-muted-foreground">{f.blurb}</p>}
                  {f.packs ? (
                    <div className="space-y-2.5">{f.packs.map((p) => pack(f.name, p))}</div>
                  ) : (
                    f.cards.length > 0 && <TileGrid ids={f.cards} tiles={tiles} ranked={f.ranked} brief={model.tab === "characters"} />
                  )}
                  {f.note && <p className={"rounded-2xl border border-dashed border-border px-4 py-3 text-[13.5px] text-muted-foreground" + (f.cards.length ? " mt-4" : "")}>{f.note}</p>}
                  {f.extra && <div className="mt-4">{pack(f.name, f.extra, true)}</div>}
                </FolderBox>
                {f.links && (
                  <p className="flex flex-wrap items-center gap-x-4 gap-y-2 px-1 pb-2 pt-1">
                    {f.links.map((l) => l.primary
                      ? <a key={l.href} href={l.href} className="inline-flex h-10 items-center rounded-full bg-primary px-[18px] text-sm font-medium text-primary-foreground hover:bg-white">{l.label}</a>
                      : <a key={l.href} href={l.href} className="text-sm text-muted-foreground underline decoration-white/25 underline-offset-4 hover:text-foreground">{l.label}</a>)}
                  </p>
                )}
              </React.Fragment>
            );
          })}
        </div>
      )}
    </div>
  );
}

// One row of the tile grid: as many of the first six cards as fit across at each width (six on the widest screens).
const PREVIEW_ROW = TILE_GRID + " max-sm:[&>li:nth-child(n+3)]:hidden max-md:[&>li:nth-child(n+4)]:hidden max-lg:[&>li:nth-child(n+5)]:hidden max-2xl:[&>li:nth-child(n+6)]:hidden";

/** A folder that opens and closes. With `preview`, a closed folder still shows that content under its heading. */
function FolderBox({ name, meta, count, countLabel, covers, open, onToggle, flash, nested, preview, children }: {
  name: string; meta?: string; count: number; countLabel?: string; covers: string[]; open: boolean; onToggle: (open: boolean) => void; flash?: boolean; nested?: boolean; preview?: React.ReactNode; children: React.ReactNode;
}) {
  const box = "scroll-mt-20 border border-border transition-colors " + (nested ? "rounded-2xl bg-background" : "rounded-[20px] bg-card") + (flash ? " border-ring" : "");
  const folder = (
    <details
      open={open}
      onToggle={(e) => onToggle((e.currentTarget as HTMLDetailsElement).open)}
      data-flash={!preview && flash ? "" : undefined}
      className={preview ? undefined : box}
    >
      <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden sm:px-5">
        <span className="hidden shrink-0 sm:flex">
          {covers.map((src, i) => <img key={i} src={"/" + src} alt="" width={24} height={34} loading="lazy" decoding="async" className="-ml-2 h-[34px] w-6 rounded-[3px] object-cover ring-1 ring-border first:ml-0" />)}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold leading-snug tracking-[-0.01em] max-sm:line-clamp-2 sm:truncate">{name}</span>
          {meta && <span className="block truncate text-xs text-subtle">{meta}</span>}
        </span>
        <span className="num shrink-0 text-xs text-subtle">{countLabel ?? `${count} ${count === 1 ? "card" : "cards"}`}</span>
        <ChevronDown className={"size-4 shrink-0 text-muted-foreground transition-transform" + (open ? " rotate-180" : "")} />
      </summary>
      <div className="border-t border-border p-4 sm:p-5">{children}</div>
    </details>
  );
  if (!preview) return folder;
  return (
    <div data-flash={flash ? "" : undefined} className={box}>
      {folder}
      {!open && <div className="border-t border-border p-4 sm:p-5">{preview}</div>}
    </div>
  );
}
