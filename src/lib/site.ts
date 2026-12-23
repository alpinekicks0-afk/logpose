export const NAV = [
  { label: "Featured", href: "/featured/" },
  { label: "All cards", href: "/cards/" },
  { label: "Chase sets", href: "/events/" },
  { label: "Characters", href: "/characters/" },
  { label: "Rarest", href: "/rarest/" },
  { label: "Marketplace", href: "/marketplace/" },
  { label: "Collections", href: "/collections/" },
];

export const FOOTER = [
  ["Browse", [["All cards", "/cards/"], ["Main series", "/cards/?kind=main"], ["Chase sets", "/events/"], ["Tiers", "/tiers/"], ["Characters", "/characters/"], ["Rarest", "/rarest/"], ["Illustrators", "/s/illustrators/"], ["Citations", "/citations/"]]],
  ["Community", [["Marketplace", "/marketplace/"], ["Collections", "/collections/"], ["Account", "/account/"], ["Socials", "/socials/"]]],
  ["About", [["About", "/about/"], ["Methodology", "/methodology/"], ["Questions", "/questions/"], ["Support", "/support/"], ["Privacy", "/privacy/"], ["Terms", "/terms/"]]],
] as const;

/** Which top-level nav item a page address belongs under. */
export function navFor(path: string): string | undefined {
  // Main Series and the set pages sit behind Cards now: they have no entry of their own in the top bar.
  if (/^\/(cards?|sets?|s|tiers?|citations)\//.test(path)) return "/cards/";
  if (/^\/events?\//.test(path)) return "/events/";
  if (/^\/characters?\//.test(path)) return "/characters/";
  for (const n of NAV) if (path.startsWith(n.href)) return n.href;
  return undefined;
}
