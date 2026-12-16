export const NAV = [
  { label: "Cards", href: "/cards/" },
  { label: "Sets", href: "/s/main-sets/" },
  { label: "Events", href: "/events/" },
  { label: "Characters", href: "/characters/" },
  { label: "Rarest", href: "/rarest/" },
  { label: "Marketplace", href: "/marketplace/" },
  { label: "Collections", href: "/collections/" },
];

export const FOOTER = [
  ["Browse", [["All cards", "/cards/"], ["Sets", "/s/main-sets/"], ["Events", "/events/"], ["Tiers", "/tiers/"], ["Characters", "/characters/"], ["Rarest", "/rarest/"], ["Illustrators", "/s/illustrators/"]]],
  ["Community", [["Marketplace", "/marketplace/"], ["Collections", "/collections/"], ["Account", "/account/"], ["Socials", "/socials/"]]],
  ["About", [["About", "/about/"], ["Methodology", "/methodology/"], ["Questions", "/questions/"], ["Support", "/support/"], ["Privacy", "/privacy/"], ["Terms", "/terms/"]]],
] as const;

/** Which top-level nav item a page address belongs under. */
export function navFor(path: string): string | undefined {
  if (/^\/(sets?|s\/main-sets)\//.test(path)) return "/s/main-sets/";
  if (/^\/(cards?|s|tiers?|featured|citations)\//.test(path)) return "/cards/";
  if (/^\/events?\//.test(path)) return "/events/";
  if (/^\/characters?\//.test(path)) return "/characters/";
  for (const n of NAV) if (path.startsWith(n.href)) return n.href;
  return undefined;
}
