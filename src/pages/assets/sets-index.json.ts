// The site's sets for the account's Sets tab and the "Track this set" buttons:
// each /event/<slug>/ page's name and the ids of its cards, rarest first.
import { CARD_SLUGS } from "@/lib/catalog";
import { allPaths, eventCards, readPage } from "@/lib/legacy";

export function GET() {
  const bySlug = new Map(Object.entries(CARD_SLUGS).map(([id, slug]) => [slug, id]));
  const out: Record<string, { n: string; c: string[] }> = {};
  for (const p of allPaths()) {
    const m = p.match(/^\/event\/([^/]+)\/$/);
    if (!m) continue;
    const c = eventCards(p).map((card) => bySlug.get(card.href.slice(6, -1))).filter((id): id is string => !!id);
    if (c.length) out[m[1]] = { n: readPage(p).h1, c };
  }
  return new Response(JSON.stringify(out), { headers: { "content-type": "application/json" } });
}
