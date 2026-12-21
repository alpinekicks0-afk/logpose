import type { Tile } from "@/lib/catalog";

/** One card in a grid: the art, its name, number and tier, and its population. */
export function TileCard({ t, note }: { t: Tile; note?: string }) {
  const sheet = t.kd === "sheet";
  const body = (
    <>
      <div className={(sheet ? "aspect-[4/5]" : "aspect-[63/88]") + " overflow-hidden rounded-[9px] bg-muted"}>
        {t.i ? (
          <img src={"/" + t.i} alt={`${t.n} ${t.no}`} loading="lazy" decoding="async" className="size-full object-cover" />
        ) : (
          <div className="grid size-full place-items-center text-xs text-subtle">No image yet</div>
        )}
      </div>
      <div className="px-0.5 pb-0.5 pt-2.5">
        <div className="flex items-start justify-between gap-2">
          <b className="block min-w-0 truncate font-medium">{t.n}</b>
          <span className="num shrink-0 text-[13px] font-medium">{t.k === null && !/\d/.test(t.p) ? "—" : t.p}</span>
        </div>
        {/* The lines under the name run the full width of the tile, so a longer one is not cut short by the population. */}
        <small className="block truncate text-xs text-subtle">
          <span className="num">{t.no}</span>
          {t.t && <> · {t.t}</>}
          {t.kd === "jumbo" && <> · <span className="font-medium text-muted-foreground">JUMBO CARD</span></>}
        </small>
        {note && <small className="block truncate text-xs text-subtle" title={note}>{note}</small>}
      </div>
    </>
  );
  const cls = "block h-full rounded-2xl border border-border bg-card p-2.5 transition-[border-color,transform]";
  return t.h ? (
    <a href={t.h} className={cls + " hover:-translate-y-0.5 hover:border-input"}>{body}</a>
  ) : (
    <div className={cls}>{body}</div>
  );
}

export const TILE_GRID = "grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-3.5 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6";

/** A grid of cards. Cards that would look identical get a line saying which set each came from. */
export function TileGrid({ ids, tiles, ranked, className }: { ids: string[]; tiles: Record<string, Tile>; ranked?: boolean; className?: string }) {
  const count = new Map<string, number>();
  for (const id of ids) {
    const t = tiles[id];
    if (t) count.set(t.n + "|" + t.no + "|" + t.t, (count.get(t.n + "|" + t.no + "|" + t.t) ?? 0) + 1);
  }
  return (
    <ul className={className ?? TILE_GRID}>
      {ids.map((id) => {
        const t = tiles[id];
        if (!t) return null;
        const twin = (count.get(t.n + "|" + t.no + "|" + t.t) ?? 0) > 1;
        return (
          <li key={id}>
            <TileCard t={t} note={ranked ? t.v : twin ? t.fs : undefined} />
          </li>
        );
      })}
    </ul>
  );
}

/** A row of pill buttons where one is selected. */
export function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="flex min-w-0 max-w-full items-center gap-2">
      <span className="label-caps shrink-0">{label}</span>
      {/* One line at every width: on a narrow screen the options scroll sideways instead of wrapping. */}
      <div className="no-scrollbar inline-flex min-w-0 overflow-x-auto rounded-full bg-muted p-[3px]" role="group" aria-label={label}>
        {options.map(([v, text]) => (
          <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)}
            className={"h-8 shrink-0 whitespace-nowrap rounded-full px-3 text-[13px] font-medium transition-colors sm:h-7 " + (value === v ? "bg-background text-foreground ring-1 ring-border" : "text-muted-foreground hover:text-foreground")}>
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}
