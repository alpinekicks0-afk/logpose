import * as React from "react";
import { Menu, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

type Hit = { n: string; no: string; t: string; h: string; i: string; p: string; k: number | null; fs: string; se: string; /** set, for cards with no event */ st: string; hay: string };
type Named = { name: string; count: number; total?: number; cover: string; alias?: string };
type FolderHit = { title: string; sub: string; count: number; cover: string; hay: string; key: string; kind: string; href: string };
type Index = { cards: Hit[]; chars: Named[]; ills: Named[]; folders: FolderHit[] };
type NavItem = { label: string; href: string };

const EMPTY: Index = { cards: [], chars: [], ills: [], folders: [] };
let cache: Promise<Index> | undefined;
const loadIndex = () => (cache ??= fetch("/search.json").then((r) => r.json()));

/** Cards that match every word, best match first: exact number, then name, then tier, then rarity. */
function searchCards(cards: Hit[], q: string): Hit[] {
  const terms = q.split(/\s+/).filter(Boolean);
  const squashed = q.replace(/[\s-]/g, "");
  return cards
    .filter((c) => terms.every((t) => c.hay.includes(t)) || (squashed.length > 2 && c.hay.replace(/[\s-]/g, "").includes(squashed)))
    .map((c) => {
      let s = 0;
      const n = c.n.toLowerCase(), num = c.no.toLowerCase(), place = c.t.toLowerCase();
      if (num === q) s += 100; else if (num.startsWith(terms[0])) s += 40;
      if (n.startsWith(terms[0])) s += 30; else if (n.includes(terms[0])) s += 15;
      for (const t of terms) { if (n.includes(t)) s += 5; if (place.includes(t)) s += 8; }
      s -= c.k === null ? 0 : Math.min(c.k / 1e5, 3);
      return { c, s };
    })
    .sort((a, b) => b.s - a.s || a.c.n.localeCompare(b.c.n))
    .slice(0, 12)
    .map((x) => x.c);
}
function searchFolders(folders: FolderHit[], q: string): FolderHit[] {
  const terms = q.split(/\s+/).filter(Boolean);
  return folders
    .filter((f) => terms.every((t) => f.hay.includes(t)))
    .map((f) => {
      let s = f.kind === "csset" ? 2 : f.kind === "season" ? 1 : 0;
      for (const t of terms) { if (f.title.toLowerCase().includes(t)) s += 3; if (f.key.toLowerCase().includes(t)) s += 4; }
      return { f, s };
    })
    .sort((a, b) => b.s - a.s || a.f.title.localeCompare(b.f.title))
    .slice(0, 4)
    .map((x) => x.f);
}
const searchNamed = (list: Named[], q: string) => {
  const terms = q.split(/\s+/).filter(Boolean);
  return list.filter((c) => terms.every((t) => c.name.toLowerCase().includes(t) || (c.alias ?? "").includes(t))).slice(0, 3);
};

/** The search palette and the phone menu. The rest of the header is plain HTML. */
const EXAMPLES = ["Luffy", "OP05-119", "Top 16", "Treasure Cup", "Manga Rare"];

// The search box in the top bar. Other pages: an icon on phones, a box from tablet width up.
const BOX = "hidden h-[34px] w-60 shrink-0 items-center lg:w-auto xl:ml-2.5 xl:min-w-[150px] xl:flex-1 gap-2 rounded-lg border border-input bg-[#0e0e0e] px-3 text-[13.5px] text-muted-foreground transition-colors hover:border-ring md:flex";
// The home page has no logo in the bar, so the box is there at every width and takes the spare
// room on phones and tablets. On wide screens the page buttons widen into the logo's room instead:
// the bar's nav grows 2 parts to this box's 3 (4 on the widest screens), which leaves the box and
// the Account button where they sit on every other page, to within 2px.
const BOX_HOME = "flex h-[34px] min-w-0 flex-1 items-center gap-2 overflow-hidden rounded-lg border border-input bg-[#0e0e0e] px-3 text-[13.5px] text-muted-foreground transition-colors hover:border-ring lg:flex-none xl:ml-2.5 xl:min-w-[150px] xl:flex-[3_1_0%] 2xl:flex-[4_1_0%]";

export default function HeaderTools({ nav, current, home = false }: { nav: NavItem[]; current?: string; /** the home page's bar, which has no logo */ home?: boolean }) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [index, setIndex] = React.useState<Index>(EMPTY);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      const typing = !!el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing)) {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    document.addEventListener("keydown", onKey);
    // Any button on a page can open the search: <button data-open-search>.
    const onClick = (e: MouseEvent) => { if ((e.target as HTMLElement | null)?.closest?.("[data-open-search]")) setOpen(true); };
    document.addEventListener("click", onClick);
    return () => { document.removeEventListener("keydown", onKey); document.removeEventListener("click", onClick); };
  }, []);

  React.useEffect(() => {
    if (open && !index.cards.length) loadIndex().then(setIndex).catch(() => {});
  }, [open, index.cards.length]);

  const q = query.trim().toLowerCase();
  const hits = React.useMemo(() => (q ? searchCards(index.cards, q) : index.cards.slice(0, 8)), [q, index.cards]);
  const chars = React.useMemo(() => (q ? searchNamed(index.chars, q) : []), [q, index.chars]);
  const ills = React.useMemo(() => (q ? searchNamed(index.ills, q) : []), [q, index.ills]);
  const folders = React.useMemo(() => (q ? searchFolders(index.folders, q) : []), [q, index.folders]);
  const pages = nav.filter((n) => !q || n.label.toLowerCase().includes(q));
  const go = (href: string) => {
    setOpen(false);
    window.location.href = href;
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={home ? BOX_HOME : BOX}
      >
        <Search className={home ? "size-[15px] shrink-0" : "size-[15px]"} />
        <span className="flex-1 whitespace-nowrap text-left">Search<span className="lg:hidden xl:inline"> cards</span></span>
        <kbd className={"num rounded-[5px] border border-border px-1.5 py-px text-[11px] lg:hidden xl:inline" + (home ? " max-md:hidden" : "")}>/</kbd>
      </button>
      {!home && (
        <Button variant="ghost" size="icon" className="rounded-lg md:hidden" aria-label="Search cards" onClick={() => setOpen(true)}>
          <Search />
        </Button>
      )}

      <Sheet>
        <SheetTrigger asChild>
          <Button variant="ghost" size="icon" className="rounded-lg lg:hidden" aria-label="Menu">
            <Menu />
          </Button>
        </SheetTrigger>
        <SheetContent side="right" className="w-72 overflow-y-auto">
          <SheetHeader>
            <SheetTitle>Log Pose</SheetTitle>
          </SheetHeader>
          <nav className="flex flex-col gap-1 px-4">
            {nav.map((n) => (
              <a key={n.href} href={n.href} aria-current={current === n.href ? "page" : undefined}
                className={"rounded-lg px-3 py-2.5 text-[15px] hover:bg-accent hover:text-foreground " + (current === n.href ? "bg-accent font-semibold text-foreground" : "text-muted-foreground")}>
                {n.label}
              </a>
            ))}
            <a href="/account/" className="rounded-lg px-3 py-2.5 text-[15px] text-muted-foreground hover:bg-accent hover:text-foreground">
              Account
            </a>
          </nav>
        </SheetContent>
      </Sheet>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="top-0 flex h-dvh max-w-none translate-y-0 flex-col overflow-hidden rounded-none border-0 p-0 sm:top-[12%] sm:block sm:h-auto sm:max-w-2xl sm:rounded-2xl sm:border" showCloseButton={false}>
            <DialogHeader className="sr-only">
              <DialogTitle>Search Log Pose</DialogTitle>
              <DialogDescription>Search for a card by name, number or tier</DialogDescription>
          </DialogHeader>
          <Command shouldFilter={false} className="min-h-0 flex-1 [&_[cmdk-input-wrapper]]:h-12">
        <div className="flex items-center [&>div]:flex-1">
          <CommandInput placeholder="Search any card: name, number, set, placement, season…" value={query} onValueChange={setQuery} />
          <button type="button" onClick={() => setOpen(false)} className="mr-3 shrink-0 rounded-lg px-2.5 py-1.5 text-[13px] font-medium text-muted-foreground hover:bg-accent hover:text-foreground sm:hidden">Close</button>
        </div>
        {!q && (
          <div className="flex flex-wrap items-center gap-1.5 border-b border-border px-3 py-2.5">
            <span className="mr-1 text-xs text-subtle">Try</span>
            {EXAMPLES.map((x) => <button key={x} type="button" onClick={() => setQuery(x)} className="h-7 rounded-full border border-input px-3 text-[12.5px] text-neutral-300 hover:bg-white/[0.08]">{x}</button>)}
          </div>
        )}
        <CommandList className="max-h-none flex-1 sm:max-h-[min(60vh,520px)]">
          <CommandEmpty>No card matches. Try a card number like OP05-119, a name, or a placement like “Top 16”.</CommandEmpty>
          {chars.length + ills.length > 0 && (
            <CommandGroup heading="Characters and illustrators">
              {chars.map((c) => (
                <CommandItem key={"c" + c.name} value={"c" + c.name} onSelect={() => go(`/characters/?open=${encodeURIComponent(c.name)}`)} className="gap-3">
                  <Thumb src={c.cover} />
                  <span className="min-w-0 flex-1"><span className="block truncate font-medium">{c.name}</span><span className="block truncate text-xs text-subtle">Character Index · championship cards rarest first, then booster pulls and promos</span></span>
                  <span className="num text-xs text-subtle">{c.total && c.total !== c.count ? `${c.count} championship · ${c.total} total` : `${c.count} cards`}</span>
                </CommandItem>
              ))}
              {ills.map((c) => (
                <CommandItem key={"i" + c.name} value={"i" + c.name} onSelect={() => go(`/illustrators/?open=${encodeURIComponent(c.name)}`)} className="gap-3">
                  <Thumb src={c.cover} />
                  <span className="min-w-0 flex-1"><span className="block truncate font-medium">{c.name}</span><span className="block truncate text-xs text-subtle">Illustrators · every card with this credit</span></span>
                  <span className="num text-xs text-subtle">{c.count} cards</span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {folders.length > 0 && (
            <CommandGroup heading="Folders">
              {folders.map((f) => (
                <CommandItem key={f.href} value={f.href} onSelect={() => go(f.href)} className="gap-3">
                  <Thumb src={f.cover} />
                  <span className="min-w-0 flex-1"><span className="block truncate font-medium">{f.title}</span><span className="block truncate text-xs text-subtle">{f.sub}</span></span>
                  <span className="num text-xs text-subtle">{f.count} cards</span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {hits.length > 0 && (
            <CommandGroup heading={q ? "Cards" : "Rarest cards"}>
              {hits.map((c) => (
                <CommandItem key={c.h} value={c.h} onSelect={() => go(c.h)} className="gap-3">
                  <Thumb src={c.i} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{c.n}</span>
                    <span className="block truncate text-xs text-subtle">
                      <span className="num">{c.no}</span>{c.t && ` · ${c.t}`}{c.fs ? ` · ${c.fs}` : c.se ? ` · ${c.se}` : c.st ? ` · ${c.st}` : ""}
                    </span>
                  </span>
                  <span className="num text-[13px] text-muted-foreground" title={c.k === null && !/\d/.test(c.p) ? "No count: Bandai never published enough to count it" : undefined}>{c.k === null && !/\d/.test(c.p) ? "—" : c.p}</span>
                </CommandItem>
              ))}
              {q && (
                <CommandItem key="all" value={"all-results " + q} onSelect={() => go(`/cards/?q=${encodeURIComponent(query.trim())}`)} className="justify-center font-medium text-foreground">
                  See all results for “{query.trim()}” →
                </CommandItem>
              )}
            </CommandGroup>
          )}
          {pages.length > 0 && (
            <CommandGroup heading="Pages">
              {pages.map((n) => (
                <CommandItem key={n.href} value={n.href} onSelect={() => go(n.href)}>
                  {n.label}
                </CommandItem>
              ))}
            </CommandGroup>
          )}
        </CommandList>
          </Command>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** A small card picture. It loads at once (the list is short), and a missing or broken one shows a card back instead of a blank. */
function Thumb({ src }: { src: string }) {
  const [broken, setBroken] = React.useState(false);
  React.useEffect(() => setBroken(false), [src]);
  return src && !broken ? (
    <img src={"/" + src} alt="" width={28} height={39} loading="eager" decoding="async" onError={() => setBroken(true)} className="h-[39px] w-7 shrink-0 rounded-[4px] bg-muted object-cover ring-1 ring-border" />
  ) : (
    <span aria-hidden="true" className="grid h-[39px] w-7 shrink-0 place-items-center rounded-[4px] bg-[repeating-linear-gradient(135deg,#1c1c1c_0_4px,#232323_4px_8px)] ring-1 ring-border">
      <span className="size-2.5 rounded-full border border-neutral-500" />
    </span>
  );
}
