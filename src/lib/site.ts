/**
 * Whether members can sign in yet. While it is off, pages do not ask visitors to sign in:
 * the prompts would only lead to "Sign-in is not switched on yet".
 */
export const SIGN_IN_LIVE = false;

export type NavItem = { label: string; href: string; menu?: [string, string][] };

/** The top bar. An item with a `menu` opens a small list of pages instead of one page. */
export const NAV: NavItem[] = [
  { label: "Featured", href: "/featured/" },
  { label: "All cards", href: "/cards/" },
  { label: "Browse", href: "/events/", menu: [["Chase sets", "/events/"], ["Sets", "/sets/"], ["Tiers", "/tiers/"], ["Illustrators", "/illustrators/"]] },
  { label: "Characters", href: "/characters/" },
  { label: "Rarest", href: "/rarest/" },
  { label: "Marketplace", href: "/marketplace/" },
  { label: "Collections", href: "/collections/" },
];

/** The phone menu: every top-bar page, the Browse pages written out, then the pages that explain the site. */
export const MOBILE_NAV: NavItem[] = [
  ...NAV.flatMap((n) => (n.menu ? n.menu.map(([label, href]) => ({ label, href })) : [n])),
  { label: "Glossary", href: "/glossary/" },
  { label: "Methodology", href: "/methodology/" },
  { label: "About", href: "/about/" },
];

export const FOOTER = [
  ["Browse", [["All cards", "/cards/"], ["Main series", "/cards/?kind=main"], ["Chase sets", "/events/"], ["Sets", "/sets/"], ["Tiers", "/tiers/"], ["Characters", "/characters/"], ["Rarest", "/rarest/"], ["Illustrators", "/illustrators/"], ["Citations", "/citations/"]]],
  ["Community", [["Marketplace", "/marketplace/"], ["Collections", "/collections/"], ["Account", "/account/"], ["Socials", "/socials/"]]],
  ["About", [["About", "/about/"], ["Glossary", "/glossary/"], ["Methodology", "/methodology/"], ["Questions", "/questions/"], ["Support", "/support/"], ["Privacy", "/privacy/"], ["Terms", "/terms/"]]],
] as const;

/** Which top-bar item a page address belongs under. Pages outside the top bar (Citations, Glossary, About…) light up nothing. */
export function navFor(path: string): string | undefined {
  if (/^\/cards?\//.test(path)) return "/cards/";
  if (/^\/(events?|sets?|tiers?|illustrators)\//.test(path)) return "/events/";
  if (/^\/characters?\//.test(path)) return "/characters/";
  for (const n of NAV) if (path.startsWith(n.href)) return n.href;
  return undefined;
}

/** The exact page a visitor is on, for marking it in a menu. */
export function isCurrent(path: string, href: string): boolean {
  if (href === "/events/") return /^\/events?\//.test(path);
  if (href === "/sets/") return /^\/sets?\//.test(path);
  if (href === "/tiers/") return /^\/tiers?\//.test(path);
  if (href === "/cards/") return /^\/cards?\//.test(path);
  if (href === "/characters/") return /^\/characters?\//.test(path);
  return path.startsWith(href);
}

/** What the symbols beside a count mean, as a tooltip. */
export function popHint(pop: string): string {
  if (!/\d/.test(pop)) return "No count: Bandai never published enough to count it";
  if (/^\d+\/\d+$/.test(pop)) return "Only one, numbered on the card";
  const parts: string[] = [];
  if (pop.includes("≈")) parts.push("an estimate, worked out from the packs awarded and the cards in each pack");
  if (pop.includes("+")) parts.push("at least this many; more may exist that can't be counted");
  return "Documented copies: " + (parts.length ? parts.join("; ") : "an exact count");
}
