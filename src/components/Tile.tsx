import type { Tile } from "@/lib/catalog";
import { popHint } from "@/lib/site";

/** One card in a grid: the art, its name, number and tier, and its population. */
export function TileCard({ t, note, hidePop }: { t: Tile; note?: string; hidePop?: boolean }) {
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
          {/* Up to two lines, so a long name is not cut off. */}
          <b className="line-clamp-2 block min-w-0 font-medium leading-snug">{t.n}</b>
          {!hidePop && <span className="num shrink-0 text-[13px] font-medium" title={popHint(t.p)}>{t.k === null && !/\d/.test(t.p) ? "—" : t.p}</span>}
        </div>
        {/* The number and the tier each get a line of their own, the full width of the tile. */}
        <small className="num mt-0.5 block truncate text-[12.5px] text-muted-foreground">{t.no}</small>
        {(t.t || t.kd === "jumbo") && (
          <small className="line-clamp-2 block text-[12.5px] leading-snug text-muted-foreground">
            {t.t}
            {t.kd === "jumbo" && <>{t.t && " · "}<span className="font-medium text-foreground">JUMBO CARD</span></>}
          </small>
        )}
        {note && <small className="line-clamp-2 block text-xs leading-snug text-subtle" title={note}>{note}</small>}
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
export function TileGrid({ ids, tiles, ranked, className, hidePop, brief }: { ids: string[]; tiles: Record<string, Tile>; ranked?: boolean; className?: string; hidePop?: boolean; /** Under each card show only its season, not the long variant line. */ brief?: boolean }) {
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
            <TileCard t={t} hidePop={hidePop} note={brief ? (t.sn ? t.sn + " season" : undefined) : ranked ? t.v : twin ? t.fs : undefined} />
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
