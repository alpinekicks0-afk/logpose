#!/usr/bin/env python3
"""Generate crawlable pages for Log Pose.

The site itself is a single page: every card lives behind a `#` fragment, and a
search engine treats everything after `#` as the same URL. So 853 cards of
original research are invisible as search results. This writes a real page per
card and per section — each with its own title, description, canonical URL,
structured data and readable content — and links them together so they can be
crawled. Every page links back into the live app.

Usage:  python3 tools/build_pages.py <site.json> <public_dir>
"""
import hashlib
import html
import json
import os
import re
import shutil
import sys

SITE = "https://logpose.cards"
# The site-wide share image and its alt text. The file name carries a version
# so apps that cached the previous preview fetch the new one; bump it (and the
# /og.png redirect in public/_redirects) whenever the image is redrawn.
OG_IMAGE = SITE + "/og-v4.png"
OG_ALT = "Log Pose, the social and data ecosystem for the ONE PIECE Trading Card Game"

# Log Pose's own social accounts, in the order they are shown on /socials/.
# (name, handle as shown, link). A row with no link yet is shown greyed out as "Coming soon".
SOCIALS = [
    ("Instagram", "@logpose.cards", "https://www.instagram.com/logpose.cards/"),
    ("YouTube", "@logposecards", "https://www.youtube.com/@logposecards"),
    ("TikTok", "@logpose.cards", "https://www.tiktok.com/@logpose.cards"),
    ("X", "@logpose_cards", "https://x.com/logpose_cards"),
    ("Reddit", "u/LogposeCards", "https://www.reddit.com/user/LogposeCards/"),
]
NAME = "Log Pose"

TAB_SLUG = {
    "treasure": "treasure-cup", "regionals": "regionals", "nationals": "national-finals",
    "worlds": "world-finals", "storecs": "store-championship", "special": "special-tournaments",
    "mainsets": "main-sets", "serials": "serialized", "promos": "iconic-promos",
    "illustrators": "illustrators",
}
MANGA_ARTIST = "Eiichiro Oda"
# Sections the Astro build no longer publishes as pages (see src/lib/catalog.ts, RETIRED_TABS).
RETIRED_SECTIONS = {"illustrators", "world-finals", "national-finals", "regionals", "treasure-cup", "serialized",
                    "special-tournaments", "store-championship", "main-sets", "iconic-promos"}
# Pages the Astro build adds on its own, listed in the sitemap alongside the ones written here.
BUILD_PAGES = ["/featured/", "/citations/", "/glossary/", "/illustrators/", "/events/world-finals/", "/events/national-finals/",
               "/events/special-tournaments/", "/events/regionals/", "/events/treasure-cups/",
               "/events/promos-and-product-releases/"]

def esc(s):
    return html.escape(str(s or ""), quote=True)

def slug(s):
    s = re.sub(r"[^a-zA-Z0-9]+", "-", str(s or "")).strip("-").lower()
    return re.sub(r"-{2,}", "-", s)

def clip(s, n):
    s = re.sub(r"\s+", " ", str(s or "")).strip()
    return s if len(s) <= n else s[: n - 1].rsplit(" ", 1)[0] + "…"


def clip_words(s, n):
    """Cut on a clause or word boundary, with no ellipsis, staying within n."""
    s = re.sub(r"\s+", " ", str(s or "")).strip()
    if len(s) <= n:
        return s
    window = s[:n]
    for sep in (". ", "! ", "? ", ": ", "; "):
        idx = window.rfind(sep)
        if idx >= 70:
            return window[:idx].rstrip(" ,;:—-") + "."
    idx = window.rfind(", ")
    if idx >= 90:
        return window[:idx].rstrip(" ,;:—-") + "."
    sp = window.rfind(" ")
    cut = window[:sp] if sp >= 40 else window
    if cut.count("(") > cut.count(")"):
        cut = cut[:cut.rfind("(")]
    return cut.rstrip(" ,;:—-(") + "."


def meta_blurb(text, limit=155):
    text = re.sub(r"\s+", " ", str(text or "")).strip()
    if len(text) <= limit:
        return text
    m = re.match(r"^(.+?[.!?])(?:\s|$)", text)
    if m and 40 <= len(m.group(1)) <= limit:
        return m.group(1)
    return clip_words(text, limit)


_TITLE_SUFFIX = " | Log Pose"


def _looks_numbered(word):
    return bool(re.search(r"\d", word or ""))


def shrink_to(text, limit):
    """Shorten on a word boundary, keeping a card-number token when there is one."""
    text = re.sub(r"\s+", " ", str(text or "")).strip(" -—")
    if len(text) <= limit:
        return text
    words = text.split()
    numbered = [w for w in words if _looks_numbered(w)]
    num = numbered[0] if numbered else ""
    others = [w for w in words if w != num]
    kept = []
    for w in others:
        trial = " ".join(kept + [w] + ([num] if num else []))
        if len(trial) <= limit:
            kept.append(w)
        else:
            break
    out = " ".join(kept + ([num] if num else [])).strip()
    if out and len(out) <= limit:
        return out
    cut = text[:limit]
    sp = cut.rfind(" ")
    if sp >= int(limit * 0.5):
        cut = cut[:sp]
    return cut.rstrip(" -—|,")


_DANGLING = {"of", "the", "a", "an", "and", "in", "on", "at", "for", "to", "from", "with", "·", "—", "-", "+", "&", "vs", "vol", "vol."}


def _tidy_tail(text):
    """Drop words a cut left hanging at the end, such as "of the" or an open bracket."""
    words = text.split()
    while len(words) > 1 and (words[-1].lower().strip(",;:") in _DANGLING or words[-1].startswith("(") and ")" not in words[-1]):
        words.pop()
    out = " ".join(words).rstrip(" ,;:—-·")
    if out.count("(") > out.count(")"):
        out = out[:out.rfind("(")].rstrip(" ,;:—-·")
    return out or text


def fit_title(core, limit=60):
    """Title of at most `limit` characters. The card name and number stay; the set is what shrinks."""
    core = re.sub(r"\s+", " ", str(core or "")).strip(" -—")
    if not core:
        core = NAME
    branded = NAME.lower() in core.lower()

    def finish(text):
        text = re.sub(r"\s+", " ", text).strip(" -—")
        if branded:
            return text if len(text) <= limit else shrink_to(text, limit)
        # The site name always closes the title; the text before it shrinks to make room.
        if len(text) + len(_TITLE_SUFFIX) > limit:
            text = _tidy_tail(shrink_to(text, limit - len(_TITLE_SUFFIX)))
        return text + _TITLE_SUFFIX

    if " — " not in core:
        return finish(core)
    head, tail = core.split(" — ", 1)
    # The long set name goes first: "OP-05 · Awakening of the New Era" becomes "OP-05" before any word is cut.
    room = limit - (0 if branded else len(_TITLE_SUFFIX))
    if len(f"{head} — {tail}") > room and " · " in tail:
        tail = tail.split(" · ", 1)[0]
    words = tail.split()
    while True:
        trial = f"{head} — {' '.join(words)}".strip(" —") if words else head
        trial = _tidy_tail(trial.rstrip(" ,;:—-"))
        if not branded and len(trial) + len(_TITLE_SUFFIX) <= limit:
            return trial + _TITLE_SUFFIX
        if branded and len(trial) <= limit:
            return trial
        if not words:
            return finish(head)
        words.pop()


def compress_set(s):
    s = str(s or "")
    reps = (
        ("PREMIUM BOOSTER -ONE PIECE CARD THE BEST- Storage Box Set", "The Best storage box"),
        ("PREMIUM BOOSTER -ONE PIECE CARD THE BEST vol.2-", "The Best vol.2"),
        ("Premium Card Collection", "PCC"),
        ("Offline Regional", "Offline"),
        ("Online Regional", "Online"),
        ("Finalist Card Set", "Finalist"),
        ("Champion Card Set", "Champion"),
        ("Winner Card Set", "Winner"),
        ("Top Players Pack", "Top Player Pack"),
        ("Storage Box Set premium foil", "storage box foil"),
        ("Championship ", "CS "),
        (" Season ", " S"),
    )
    for a, b in reps:
        s = s.replace(a, b)
    return re.sub(r"\s+", " ", s).strip(" -·")


def set_short(c):
    """Short set label that distinguishes printings of the same card."""
    raw = c.get("fromSet") or c.get("set") or ""
    raw = re.sub(r"\s*\(\d+\s+cards, awarded as one set\)", "", raw).strip()
    parens = [p.strip() for p in re.findall(r"\(([^)]*)\)", raw) if not re.search(r"\d+\s+cards", p)]
    base = compress_set(re.sub(r"\([^)]*\)", " ", raw))
    place = (c.get("place") or "").strip()
    if place:
        base = re.sub(rf"\b{re.escape(place)}\b", " ", base, count=1, flags=re.I)
    base = re.sub(r"\s+", " ", base).strip(" -·,")
    extra = compress_set(parens[-1]) if parens else ""
    extra = re.sub(r"\bpromo\b", "", extra, flags=re.I)
    extra = re.sub(r"\s+", " ", extra).strip(" -·,")
    if extra and extra.lower() not in base.lower():
        # A long product name plus a parenthetical note truncates the note,
        # which is usually the part that tells the printings apart.
        short = extra if len(base) > 28 else f"{base} {extra}".strip()
    else:
        short = base
    if not short:
        short = compress_set(c.get("variant") or place or c.get("tab") or "")
    return re.sub(r"\s+", " ", short).strip(" -·")


def card_titles(cards, ids):
    shorts = {cid: set_short(cards[cid]) for cid in ids}
    groups = {}
    for cid in ids:
        c = cards[cid]
        key = (c.get("name"), c.get("number"), c.get("place") or "", shorts[cid])
        groups.setdefault(key, []).append(cid)
    for members in groups.values():
        if len(members) < 2:
            continue
        for cid in members:
            extra = cards[cid].get("distributed") or cid
            shorts[cid] = f"{shorts[cid]} {extra}".strip()
    clash = {}
    for cid in ids:
        c = cards[cid]
        clash.setdefault((c.get("name"), c.get("number"), c.get("place") or "", shorts[cid]), []).append(cid)

    def token_for(cid, members):
        mine = slug(cid).split("-")
        others = [slug(o).split("-") for o in members if o != cid]
        for i, part in enumerate(mine):
            if part.isdigit():
                continue
            if any(i >= len(o) or o[i] != part for o in others):
                return part
        return slug(cid)[-8:]

    tokens = {}
    for members in clash.values():
        if len(members) < 2:
            continue
        for cid in members:
            tokens[cid] = token_for(cid, members)
    titles = {}
    used = {}
    for cid in ids:
        c = cards[cid]
        place = (c.get("place") or "").strip()
        short = shorts[cid]
        token = tokens.get(cid, "")
        # Identical printings only differ by a bit of the card id. Put that bit
        # in the title instead of the long tier, which would otherwise hide it.
        if token:
            head = " ".join(x for x in (c.get("name"), c.get("number"), token) if x)
        else:
            head = " ".join(x for x in (c.get("name"), c.get("number"), place) if x)
        options = []
        for extra in (short, f"{short} {c.get('language') or ''}".strip(), f"{short} {token}".strip(), token):
            extra = re.sub(r"\s+", " ", extra).strip()
            if extra and extra.lower() not in head.lower():
                options.append(f"{head} — {extra}")
            else:
                options.append(head)
        t = None
        for core in options:
            cand = fit_title(core)
            number_ok = c.get("number") and c["number"].lower() in cand.lower()
            token_ok = not token or token.lower() in cand.lower()
            if cand not in used and number_ok and token_ok:
                t = cand
                break
        if t is None:
            # Every candidate is taken by another printing: tell this one apart by the last part of its id.
            mark = slug(cid).split("-")[-1]
            t = fit_title(f"{c.get('name')} {c.get('number')} {mark}")
            n = 2
            core = f"{c.get('name')} {c.get('number')} {mark}"
            while t in used:
                # The counter is added after shortening, so it can never be the part that is cut.
                room = 60 - len(_TITLE_SUFFIX) - len(str(n)) - 1
                t = f"{shrink_to(core, room)} {n}{_TITLE_SUFFIX}"
                n += 1
        used[t] = cid
        titles[cid] = t
    return titles, shorts


def card_descriptions(cards, ids, shorts):
    descs = {}
    used = {}
    for cid in ids:
        c = cards[cid]
        place = (c.get("place") or "").strip()
        who = f"{c['name']} {c['number']}" + (f" ({place})" if place else "")
        pop = c.get("pop") or "unpublished"
        short = shorts.get(cid) or ""
        words = short.split()
        d = None
        while True:
            setbit = (" from " + " ".join(words)) if words else ""
            cand = re.sub(r"\s+", " ", f"{who}{setbit}: documented population {pop}.").strip()
            if len(cand) <= 155 and cand.count("(") == cand.count(")"):
                d = cand
                break
            if not words:
                d = clip_words(f"{c['number']} ({place}): documented population {pop}." if place else f"{c['number']}: documented population {pop}.", 155)
                break
            words.pop()
        if d in used:
            token = slug(cid).split("-")[-1]
            d = clip_words(f"{who} ({token}): documented population {pop}.", 155)
            n = 2
            while d in used:
                d = clip_words(f"{c['number']} {token} {n}: documented population {pop}.", 155)
                n += 1
        used[d] = cid
        descs[cid] = d
    return descs


def card_img(c, eager=False):
    if not c.get("image"):
        return ""
    sheet = c.get("kind") == "sheet"
    if eager:
        w, h = (220, 275) if sheet else (220, 307)
        loading = 'loading="eager" fetchpriority="high"'
    else:
        w, h = (140, 175) if sheet else (140, 195)
        loading = 'loading="lazy"'
    alt = f"{c.get('name','')} {c.get('number','')}".strip()
    if c.get("place"):
        alt += f" {c['place']}"
    cls = ' class="sheet"' if sheet else ""
    return (f'<img{cls} src="/{esc(c["image"])}" alt="{esc(alt)}" width="{w}" height="{h}" '
            f'decoding="async" {loading}>')


def og_extra(alt, width, height):
    return (f'<meta property="og:image:width" content="{width}">\n'
            f'<meta property="og:image:height" content="{height}">\n'
            f'<meta property="og:image:alt" content="{esc(alt)}">')


def load_existing_slugs(out_dir):
    """Map card id to the slug already published, from each page's dex link."""
    found = {}
    root = os.path.join(out_dir, "card")
    if not os.path.isdir(root):
        return found
    for name in os.listdir(root):
        path = os.path.join(root, name, "index.html")
        if not os.path.isfile(path):
            continue
        with open(path, encoding="utf-8") as f:
            text = f.read()
        m = re.search(r'class="cta" href="/#[^"]+/([^"]+)"', text)
        if m:
            found[m.group(1)] = name
    return found


def is_counter_slug(old, base):
    return bool(old and base and re.fullmatch(re.escape(base) + r"-[2-9]\d*", old))


def _cut_slug(s, limit):
    """At most `limit` characters, ending on a whole word."""
    if len(s) <= limit:
        return s.strip("-")
    cut = s[:limit]
    if s[limit] != "-" and "-" in cut:
        cut = cut[:cut.rfind("-")]
    return cut.strip("-")


def cut_mid_word(old, c, base):
    """True when a published slug was cut off inside a word, so it is worth replacing (with a redirect)."""
    place = slug(c.get("place") or "")
    full = slug(set_short(c))
    for code in {full[:42], full}:
        parts = [base]
        if place and place not in base.split("-"):
            parts.append(place)
        if code and code not in "-".join(parts):
            parts.append(code)
        whole = slug("-".join(parts))
        if len(whole) > 90 and whole[90] != "-" and old == whole[:90].strip("-"):
            return True
    if len(full) > 42 and full[42] != "-" and old.endswith(full[:42].strip("-")):
        return True
    # A slug made from an older, longer set name: cut inside a word that the current name no longer has.
    return bool(re.search(r"-(releases-octo|anniversar)$", old))


def describe_slug(cid, c, base, taken):
    place = slug(c.get("place") or "")
    code = _cut_slug(slug(set_short(c)), 42)
    parts = [base]
    if place and place not in base.split("-"):
        parts.append(place)
    if code and code not in "-".join(parts):
        parts.append(code)
    s = _cut_slug(slug("-".join(parts)), 90) or base
    if s in taken or is_counter_slug(s, base):
        s = _cut_slug(slug(f"{base}-{place}-{cid}"), 90)
    n = 2
    orig = s
    while s in taken or is_counter_slug(s, base):
        s = f"{orig[:82].rstrip('-')}-{n}"
        n += 1
    return s


def redirect_targets(out_dir):
    """Slugs that are only the destination of a rename, so they can still move."""
    targets = set()
    path = os.path.join(out_dir, "_redirects")
    if not os.path.isfile(path):
        return targets
    for line in open(path, encoding="utf-8"):
        parts = line.split()
        if len(parts) >= 3 and parts[-1] == "301" and parts[1].startswith("/card/"):
            targets.add(parts[1].strip("/").split("/")[-1])
    return targets


def assign_slugs(cards, out_dir):
    """Keep every descriptive URL. Replace only bare -2/-3 counter suffixes.

    A slug that is itself the target of a rename can still be rewritten, so a
    clearer set label replaces a truncated one and the 301 follows it.
    """
    existing = load_existing_slugs(out_dir)
    movable = redirect_targets(out_dir)
    card_slug = {}
    taken = {}
    redirects = []  # (old, new)
    pending = []
    for cid, c in cards.items():
        if c.get("kind") == "sheet":
            continue
        base = slug(f"{c['name']}-{c['number']}")[:70] or slug(cid)[:70]
        old = existing.get(cid)
        if old and old not in movable and not is_counter_slug(old, base) and old not in taken and not cut_mid_word(old, c, base):
            card_slug[cid] = old
            taken[old] = cid
        else:
            pending.append((cid, base, old))
    for cid, base, old in pending:
        s = describe_slug(cid, cards[cid], base, taken)
        taken[s] = cid
        card_slug[cid] = s
        if old and old != s:
            redirects.append((old, s))
    return card_slug, redirects


def related_groups(cid, cards, char_of, card_slug, limit=6):
    c = cards[cid]
    def live(i):
        return i in card_slug and i != cid and cards[i].get("kind") != "sheet"
    same_num = [i for i in cards if live(i) and cards[i].get("number") == c.get("number")]
    who = char_of.get(cid)
    same_char = [i for i in cards if live(i) and who and char_of.get(i) == who and i not in same_num]
    set_name = c.get("fromSet") or ""
    # A product-line "set" such as "Paramount War [OP-02] promo" is shared by
    # unrelated prizes. Prize-set names (fromSet) are the real grouping.
    same_set = []
    if set_name:
        same_set = [i for i in cards if live(i) and cards[i].get("fromSet") == set_name
                    and i not in same_num and i not in same_char]
    def rank(i):
        k = cards[i].get("popKey")
        return (k is None, k if isinstance(k, (int, float)) else 10**12, cards[i].get("name") or "")
    same_num.sort(key=rank)
    same_char.sort(key=rank)
    same_set.sort(key=rank)
    groups = []
    if same_num:
        groups.append((f"Other prints of {c.get('number')}", same_num[:limit]))
    if who and same_char:
        groups.append((f"More {who} cards", same_char[:limit]))
    if same_set:
        groups.append(("Same set", same_set[:limit]))
    return groups


def sync_data_asset(out_dir):
    """Keep the catalog filename equal to a hash of its bytes."""
    assets = os.path.join(out_dir, "assets")
    if not os.path.isdir(assets):
        return
    files = [f for f in os.listdir(assets) if re.fullmatch(r"data\.[0-9a-f]+\.js", f)]
    if len(files) != 1:
        return
    path = os.path.join(assets, files[0])
    digest = hashlib.sha256(open(path, "rb").read()).hexdigest()[:10]
    new_name = f"data.{digest}.js"
    if files[0] != new_name:
        os.replace(path, os.path.join(assets, new_name))
    index = os.path.join(out_dir, "index.html")
    if not os.path.isfile(index):
        return
    text = open(index, encoding="utf-8").read()
    updated = re.sub(r"/assets/data\.[0-9a-f]+\.js", f"/assets/{new_name}", text)
    if updated != text:
        with open(index, "w", encoding="utf-8") as f:
            f.write(updated)


SHELL = """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title}</title>
<meta name="description" content="{desc}">
<link rel="canonical" href="{canon}">
<meta name="theme-color" content="#fff">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta property="og:type" content="{ogtype}">
<meta property="og:site_name" content="Log Pose">
<meta property="og:url" content="{canon}">
<meta property="og:title" content="{ogtitle}">
<meta property="og:description" content="{desc}">
<meta property="og:image" content="{ogimage}">
{ogextra}
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="{ogtitle}">
<meta name="twitter:description" content="{desc}">
<meta name="twitter:image" content="{ogimage}">
{jsonld}
<style>
:root{{--sea:#fff;--gold:#a8791a;--gold-hi:#e3b24a;--gold-line:#c9952c;--parchment:#000;--parchment2:#0c0c0c;--ink:#fff;--rule:rgba(255,255,255,0.16);accent-color:#fff;color-scheme:dark}}
*{{box-sizing:border-box}}
body{{margin:0;background:var(--parchment);color:var(--ink);
 font:17px/1.65 Georgia,"Iowan Old Style","Times New Roman",serif;-webkit-text-size-adjust:100%}}
header{{background:var(--sea);color:var(--parchment);padding:14px 20px;display:flex;align-items:center;justify-content:space-between;gap:12px}}
header{{position:sticky;top:0;z-index:50;box-shadow:0 2px 10px rgba(0,0,0,.3)}}
html{{scroll-padding-top:72px}}
header a.lp-acct,header a.lp-mkt,header a.lp-soc,header a.lp-back{{font:600 13px/1.2 system-ui,sans-serif;letter-spacing:0;border:1px solid rgba(70,70,70,0.55);border-radius:999px;padding:6px 12px;white-space:nowrap}}
header .lp-nav{{display:flex;gap:8px;align-items:center}}
@media (max-width:520px){{header{{padding:10px 14px;gap:8px}} header .lp-nav{{gap:6px}} header a.lp-brand{{gap:7px;min-width:0}}
 header a.lp-acct,header a.lp-mkt,header a.lp-soc,header a.lp-back{{font-size:12px;padding:5px 9px}}
 header .lp-nav .lbl{{display:none}} header a.lp-brand{{flex:none;font-size:17px}} header .lp-mark{{width:24px;height:24px}}}}
@media (max-width:380px){{header a.lp-mkt{{display:none}}}}
header a{{color:var(--parchment);text-decoration:none;font-weight:700;letter-spacing:.04em}}
header .g{{color:var(--gold)}}
header a.lp-brand{{display:inline-flex;align-items:center;gap:9px;white-space:nowrap}}
header .lp-mark{{width:26px;height:26px;flex:none}}
main{{max-width:760px;margin:0 auto;padding:28px 20px 72px}}
nav.crumb{{font-size:14px;margin-bottom:18px;color:#ababab}}
nav.crumb a{{color:#eeeeee}}
h1{{font-size:30px;line-height:1.2;margin:.2em 0 .1em}}
h2{{font-size:21px;margin:1.9em 0 .5em;border-bottom:1px solid var(--rule);padding-bottom:.25em}}
h3{{font-size:17px;margin:1.3em 0 .35em}}
.sub{{color:#ababab;margin:.2em 0 1.2em;font-size:16px}}
.hero{{display:flex;gap:22px;align-items:flex-start;flex-wrap:wrap}}
.hero img{{width:220px;max-width:46vw;height:auto;aspect-ratio:63/88;border-radius:8px;box-shadow:0 8px 24px rgba(255,255,255,0.075)}}
.hero img.sheet{{aspect-ratio:4/5}}
.pop{{display:inline-block;background:var(--sea);color:var(--gold);font:700 25px/1 ui-monospace,Menlo,monospace;
 padding:12px 18px;border-radius:10px;margin:.4em 0}}
.pop small{{display:block;color:var(--parchment2);font:600 11px/1.5 system-ui,sans-serif;
 letter-spacing:.09em;text-transform:uppercase;margin-top:6px}}
dl{{display:grid;grid-template-columns:minmax(120px,170px) 1fr;gap:6px 18px;margin:1.1em 0}}
dt{{font:600 12px/1.6 system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:#ababab}}
dd{{margin:0}}
table{{width:100%;border-collapse:collapse;font-size:15px;margin:.6em 0}}
th,td{{text-align:left;padding:7px 9px;border-bottom:1px solid var(--rule);vertical-align:top}}
th{{font:600 12px/1.5 system-ui,sans-serif;letter-spacing:.07em;text-transform:uppercase;color:#ababab}}
td.n{{text-align:right;font-family:ui-monospace,Menlo,monospace;white-space:nowrap}}
ul{{padding-left:1.1em}} li{{margin:.3em 0}}
a{{color:#eeeeee}}
.cta{{display:inline-block;background:var(--sea);color:var(--parchment);text-decoration:none;
 padding:12px 22px;border-radius:999px;font:700 14px/1 system-ui,sans-serif;letter-spacing:.07em;
 text-transform:uppercase;margin:1.4em 0}}
.grid{{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:14px;margin:1em 0;padding:0;list-style:none}}
h2[id]{{scroll-margin-top:84px}} h2 small{{font-weight:400;font-size:14px;opacity:.7;margin-left:.4em}}
.ill-index{{font-size:15px;line-height:1.9}}
.grid a{{text-decoration:none;color:inherit;display:block}}
.grid img{{width:100%;height:auto;aspect-ratio:63/88;border-radius:6px;display:block;background:rgba(255,255,255,0.06)}}
.grid img.sheet{{aspect-ratio:4/5}}
.grid b{{display:block;font:600 14px/1.35 system-ui,sans-serif;margin-top:6px}}
.grid span{{display:block;font:500 12px/1.4 system-ui,sans-serif;color:#ababab}}
.note{{background:rgba(70,70,70,0.14);border-left:3px solid var(--gold-hi);padding:10px 14px;margin:.8em 0;font-size:15px}}
header{{border-bottom:3px solid var(--gold-line)}}
h2{{border-bottom-color:rgba(227,178,74,.6)}}
.pop{{border:2px solid var(--gold-line)}}
td.n,.grid span{{color:var(--gold-hi)}}
nav.crumb a:hover,main a:hover,footer a:hover{{color:var(--gold-hi)}}
.socials{{display:grid;gap:12px;max-width:560px;margin:24px 0 8px;padding:0;list-style:none}}
.socials a,.socials div{{display:flex;align-items:center;gap:14px;padding:16px 18px;border:1px solid var(--rule);border-radius:12px;background:rgba(255,255,255,.05);color:var(--ink);text-decoration:none}}
.socials a:hover{{border-color:var(--gold-hi);background:rgba(255,255,255,.09);color:var(--ink)}}
.socials b{{font:700 20px/1.2 Georgia,serif;flex:none}}
.socials span{{font:15px/1.3 system-ui,sans-serif;color:var(--gold-hi);margin-left:auto;text-align:right;overflow-wrap:anywhere}}
.socials i{{font-style:normal;color:var(--gold-hi);flex:none}}
.socials div{{opacity:.5}} .socials div span{{color:#aaa}}
footer{{border-top:1px solid var(--rule);margin-top:48px;padding-top:18px;font-size:14px;color:#ababab}}
@media (max-width:520px){{dl{{grid-template-columns:1fr;gap:2px 0}} dd{{margin-bottom:.7em}} h1{{font-size:25px}}}}
</style>
</head>
<body>
<header><a class="lp-brand" href="/"><svg class="lp-mark" viewBox="4 4 56 56" aria-hidden="true"><path d="M10.5 21.33A24 24 0 0 1 44 11.22M52.85 20.11A24 24 0 0 1 43.27 53.19M32.84 55.99A24 24 0 0 1 8 31.58" fill="none" stroke="#000" stroke-width="3.5" stroke-linecap="round"/><circle cx="8.75" cy="26.03" r="2.3" fill="#c9952c"/><circle cx="38.21" cy="55.18" r="2.3" fill="#c9952c"/><path d="M52.15 11.85 28.75 28.75 32 32z" fill="#dba63c"/><path d="M52.15 11.85 35.25 35.25 32 32z" fill="#b07d1e"/><path d="M19 45 28.75 28.75 32 32z" fill="#000"/><path d="M19 45 35.25 35.25 32 32z" fill="#131313"/><circle cx="32" cy="32" r="1.7" fill="#fff" stroke="#000" stroke-width=".9"/></svg><span>Log <span class="g">Pose</span></span></a><span class="lp-nav"><a class="lp-back" href="/" title="Go back to the previous page" aria-label="Back">←<span class="lbl"> Back</span></a><a class="lp-mkt" href="/marketplace/" aria-label="Marketplace">Market<span class="lbl">place</span></a><a class="lp-soc" href="/socials/" title="Log Pose on Instagram, YouTube, TikTok, X and Reddit">Socials</a><a class="lp-acct" href="/account/">Account</a></span></header>
<script>(function(){{var b=document.querySelector("header a.lp-back");if(!b)return;b.addEventListener("click",function(e){{var same=false;try{{same=!!document.referrer&&new URL(document.referrer).origin===location.origin}}catch(x){{}}if(same&&history.length>1){{e.preventDefault();history.back()}}}})}})();</script>
<main>
{body}
<footer>
<p><strong>Log Pose</strong> is an unofficial fan project. Not affiliated with, endorsed by or connected to
Bandai, Shueisha, Toei Animation or Eiichiro Oda. All card images and artwork belong to their respective owners.
Population figures are our own research from the official sources cited on each page.</p>
<p><a href="/">Home</a> · <a href="/sets/">Sets</a> · <a href="/events/">Chase sets</a> · <a href="/tiers/">Tiers</a> · <a href="/cards/">All cards</a> · <a href="/characters/">Characters</a> · <a href="/rarest/">Rarest</a> · <a href="/about/">About</a> · <a href="/methodology/">Methodology</a> · <a href="/marketplace/">Marketplace</a> · <a href="/collections/">Collections</a> · <a href="/socials/">Socials</a> · <a href="/account/">Account</a> · <a href="/support/">Support</a> · <a href="/privacy/">Privacy</a> · <a href="/terms/">Terms</a></p>
</footer>
</main>
<script src="/assets/account.js" defer></script>
</body>
</html>
"""


def page(path, out_dir, **kw):
    kw.setdefault("ogtype", "article")
    kw.setdefault("ogimage", OG_IMAGE)
    kw.setdefault("jsonld", "")
    kw.setdefault("ogextra", og_extra(
        OG_ALT, 1200, 630))
    d = os.path.join(out_dir, path.strip("/"))
    os.makedirs(d, exist_ok=True)
    with open(os.path.join(d, "index.html"), "w", encoding="utf-8") as f:
        f.write(SHELL.format(**kw))


def ld(obj):
    return '<script type="application/ld+json">' + json.dumps(obj, ensure_ascii=False) + "</script>"


def main(site_json, out_dir):
    data = json.load(open(site_json, encoding="utf-8"))
    cards, secs, sch, src = data["cards"], data["secs"], data["sch"], data["src"]
    tabnames, spotlight = data["tabNames"], data.get("spotlight", {})

    # Character groupings are needed while writing card pages, so load first.
    chars_path = os.path.join(os.path.dirname(site_json), "chars.json")
    chars = json.load(open(chars_path, encoding="utf-8")) if os.path.exists(chars_path) else []
    char_slug = {ch["name"]: slug(ch["name"])[:70] for ch in chars}
    char_of = {}
    for ch in chars:
        for i in ch["ranked"] + ch["extra"]:
            char_of.setdefault(i, ch["name"])

    # ---- card pages -----------------------------------------------------
    urls = []
    # Keep descriptive URLs. Only the bare numeric suffixes (-2, -3, …) move
    # to a set-based slug; those old paths are 301'd at the end.
    card_slug, redirects = assign_slugs(cards, out_dir)
    page_ids = list(card_slug)
    titles, shorts = card_titles(cards, page_ids)
    descs = card_descriptions(cards, page_ids, shorts)

    import landings
    landing_plan = landings.plan_from_site(
        cards, secs, card_slug,
        set(landings.existing_titles(out_dir)) | set(titles.values()),
    )

    def artist_names(c):
        return [x.strip() for x in str(c.get("artist") or "").split(" / ") if x.strip()]
    artist_ids = {}
    for cid, c in cards.items():
        for name in artist_names(c):
            artist_ids.setdefault(name, []).append(cid)
    def by_artist_ids(names):
        out = []
        for name in names:
            for o in artist_ids.get(name, []):
                if o not in out:
                    out.append(o)
        return out

    for cid, c in cards.items():
        if cid not in card_slug:
            continue
        s = card_slug[cid]
        canon = f"{SITE}/card/{s}/"
        tab = c.get("tab") or "featured"
        tabname = tabnames.get(tab, "the log")

        h1 = f"{c['name']} · {c['number']}"
        title = titles[cid]
        popline = c.get("pop") or "unpublished"
        desc = descs[cid]

        body = [f'<nav class="crumb"><a href="/">Log Pose</a> › <a href="/s/{TAB_SLUG.get(tab, slug(tab))}/">{esc(tabname)}</a> › {esc(c["number"])}</nav>']
        body.append('<div class="hero">')
        hero = card_img(c, eager=True)
        if hero:
            body.append(hero)
        body.append("<div>")
        body.append(f"<h1>{esc(h1)}</h1>")
        if c.get("place"):
            body.append(f'<p class="sub">{esc(c["place"])}{" · " + esc(c["language"]) if c.get("language") else ""}</p>')
        label = "Documented population" if c.get("popKey") else "Print run"
        body.append(f'<div class="pop">{esc(popline)}<small>{esc(label)}</small></div>')
        body.append(f'<div class="lp-actions" data-card="{esc(cid)}"></div>')
        body.append("</div></div>")
        # Members' listings of this card for sale; filled in by /assets/listings.js.
        body.append(f'<div class="lp-listings" data-card="{esc(cid)}"><p class="sub">Looking to buy or sell this card? '
                    f'See the <a href="/marketplace/">Marketplace</a>.</p></div>'
                    f'<script src="/assets/listings.js" defer></script>')

        if spotlight.get(cid, {}).get("lore"):
            body.append(f"<p>{esc(spotlight[cid]['lore'])}</p>")
        elif c.get("variant"):
            body.append(f"<p>{esc(c['variant'])}</p>")

        body.append("<h2>Card details</h2><dl>")
        for k, v in [
            ("Card number", c.get("number")), ("Set", c.get("set")),
            ("Rarity / tier", c.get("place")), ("Language", c.get("language")),
            ("Illustrator", c.get("artist")),
            ("Distributed", c.get("distributed")), ("How to get it", c.get("placement")),
        ]:
            if v:
                body.append(f"<dt>{esc(k)}</dt><dd>{esc(v)}</dd>")
        body.append("</dl>")

        # Illustrator credit: who drew this printing, and their other cards here.
        names = artist_names(c)
        if names:
            body.append('<h2 id="artist">Illustrator</h2>')
            if c["artist"] == MANGA_ARTIST:
                line = ("The artwork on this card is <strong>Eiichiro Oda</strong>&rsquo;s own drawing, "
                        "taken from the original manga.")
            else:
                line = f"This printing was illustrated by <strong>{esc(' and '.join(names))}</strong>."
            others = [o for o in by_artist_ids(names) if o != cid and o in card_slug]
            if others:
                line += (f" {len(others)} other card{'s' if len(others) != 1 else ''} on Log Pose "
                         f"{'carry' if len(others) != 1 else 'carries'} the same credit:")
            body.append(f"<p>{line}</p>")
            if others:
                body.append('<ul class="artist-cards">')
                for o in others[:24]:
                    oc = cards[o]
                    body.append(f'<li><a href="/card/{card_slug[o]}/">{esc(oc["name"])} · {esc(oc["number"])}</a>'
                                f'{" (" + esc(oc["place"]) + ")" if oc.get("place") else ""}</li>')
                body.append("</ul>")
                if len(others) > 24:
                    body.append(f'<p class="sub">And {len(others) - 24} more in the <a href="/#{esc(tab)}/{esc(cid)}">full dex</a>.</p>')
            body.append(f'<p><a href="/s/illustrators/#{slug(names[0])}">Every card by {esc(names[0])} →</a></p>')
            if c["artist"] == MANGA_ARTIST:
                body.append('<p class="sub">Source: Bandai&rsquo;s <a href="https://en.onepiece-cardgame.com/cardlist/" '
                            'rel="nofollow noopener" target="_blank">official card list</a> files this artwork under '
                            'Illustration Type: Comic.</p>')
            else:
                body.append('<p class="sub">Illustrator credit as listed by <a href="https://onepiece.limitlesstcg.com/cards" '
                            'rel="nofollow noopener" target="_blank">Limitless TCG</a>.</p>')

        if c.get("dist"):
            rows = []
            for d in c["dist"]:
                s_ = sch.get(d["schedule"]) or {}
                rows.append(
                    "<tr><td>{}</td><td>{}</td><td class='n'>{}</td></tr>".format(
                        esc(s_.get("season", d["schedule"])),
                        esc(d.get("placement") or s_.get("label", "")),
                        esc(d.get("perEvent", "")),
                    )
                )
            if rows:
                body.append("<h2>Where the copies come from</h2>")
                body.append("<table><thead><tr><th>Season</th><th>Placement</th><th>Per event</th></tr></thead><tbody>")
                body.extend(rows)
                body.append("</tbody></table>")

        if c.get("gaps"):
            body.append("<h2>What the number can&rsquo;t account for</h2>")
            for g in c["gaps"]:
                body.append(f'<div class="note"><strong>{esc(g["title"])}</strong><br>{esc(clip(g["text"], 420))}</div>')

        links = [src[k] for k in c.get("sources", []) if k in src]
        if links:
            body.append("<h2>Sources</h2><ul>")
            for s_ in links:
                body.append(f'<li><a href="{esc(s_["url"])}" rel="nofollow noopener" target="_blank">{esc(s_["title"])}</a></li>')
            body.append("</ul>")

        body.append(f'<p><a class="cta" href="/#{esc(tab)}/{esc(cid)}">Open in the full dex →</a></p>')

        # Related cards are per card: other printings, the same character,
        # then the same prize set. Not the first six cards of the section.
        rel = []
        who = char_of.get(cid)
        if who and who in char_slug:
            rel.append(f'<a href="/character/{char_slug[who]}/">All {esc(who)} cards</a>')
        rel.append(f'<a href="/s/{TAB_SLUG.get(tab, slug(tab))}/">All {esc(tabname)} cards</a>')
        for href, label in landing_plan.links.get(cid, []):
            rel.append(f'<a href="{esc(href)}">{esc(label)}</a>')
        groups = related_groups(cid, cards, char_of, card_slug)
        if rel or groups:
            body.append("<h2>Related cards</h2>")
            if rel:
                body.append("<p>" + " · ".join(rel) + "</p>")
            for label, sibs in groups:
                body.append(f"<h3>{esc(label)}</h3>")
                body.append('<ul class="grid">')
                for i in sibs:
                    c2 = cards[i]
                    body.append(f'<li><a href="/card/{card_slug[i]}/">{card_img(c2)}<b>{esc(c2["name"])}</b>'
                                f'<span>{esc(c2["number"])} · {esc(c2.get("pop") or "")}</span></a></li>')
                body.append("</ul>")

        jl = ld({
            "@context": "https://schema.org", "@type": "ItemPage",
            "name": f"{c['name']} {c['number']}", "description": desc, "url": canon,
            "isPartOf": {"@type": "WebSite", "name": NAME, "url": SITE + "/"},
            "breadcrumb": {"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
                {"@type": "ListItem", "position": 1, "name": NAME, "item": SITE + "/"},
                {"@type": "ListItem", "position": 2, "name": tabname, "item": f"{SITE}/s/{TAB_SLUG.get(tab, slug(tab))}/"},
                {"@type": "ListItem", "position": 3, "name": f"{c['name']} {c['number']}", "item": canon},
            ]},
        })
        img_alt = f"{c['name']} {c['number']}" + (f" {c['place']}" if c.get("place") else "") + " card"
        if c.get("image"):
            ogimage = SITE + "/" + c["image"]
            extra = og_extra(img_alt, 800, 1000) if c.get("kind") == "sheet" else og_extra(img_alt, 630, 880)
        else:
            ogimage = OG_IMAGE
            extra = None
        page(f"/card/{s}/", out_dir, title=esc(title), desc=esc(desc), canon=canon,
             ogtitle=esc(title), ogimage=ogimage,
             **({"ogextra": extra} if extra else {}),
             jsonld=jl, body="\n".join(body))
        urls.append((canon, "monthly", "0.7"))

    # ---- section pages --------------------------------------------------
    for tab, s in secs.items():
        if s.get("dynamic"):
            continue
        sl = TAB_SLUG.get(tab, slug(tab))
        canon = f"{SITE}/s/{sl}/"
        ids = [i for c in s["categories"] for i in c["cards"] if i in card_slug]
        body = [f'<nav class="crumb"><a href="/">Log Pose</a> › {esc(s["title"])}</nav>',
                f'<h1>{esc(s["title"])}</h1>',
                f'<p class="sub">{esc(clip(s["blurb"], 400))}</p>',
                f'<p><a class="cta" href="/#{esc(tab)}">Browse {esc(s["title"])} in the dex →</a></p>']
        for cat in s["categories"]:
            live = [i for i in cat["cards"] if i in card_slug]
            if not live:
                continue
            body.append(f"<h2>{esc(cat['name'])}</h2>")
            if cat.get("blurb"):
                body.append(f"<p>{esc(clip(cat['blurb'], 320))}</p>")
            body.append('<ul class="grid">')
            for i in live:
                c = cards[i]
                img = card_img(c)
                body.append(
                    f'<li><a href="/card/{card_slug[i]}/">{img}'
                    f'<b>{esc(c["name"])}</b><span>{esc(c["number"])} · {esc(c.get("pop") or "")}</span></a></li>'
                )
            body.append("</ul>")
        sec_title = fit_title(f"{s['title']} prize cards")
        sec_desc = meta_blurb(s.get("blurb") or s["title"])
        jl = ld({"@context": "https://schema.org", "@type": "CollectionPage",
                 "name": s["title"], "description": sec_desc, "url": canon,
                 "isPartOf": {"@type": "WebSite", "name": NAME, "url": SITE + "/"}})
        page(f"/s/{sl}/", out_dir, title=esc(sec_title),
             desc=esc(sec_desc), canon=canon, ogtitle=esc(sec_title),
             jsonld=jl, body="\n".join(body))
        # These sections have no page of their own in the built site: their addresses redirect to All cards.
        if sl not in RETIRED_SECTIONS:
            urls.append((canon, "weekly", "0.8"))

    # ---- illustrators page ----------------------------------------------
    ill = secs.get("illustrators")
    if ill and ill.get("categories"):
        canon = f"{SITE}/s/illustrators/"
        cats = []
        for cat in ill["categories"]:
            live = [i for i in cat["cards"] if i in card_slug]
            live.sort(key=lambda i: (cards[i].get("popKey") if cards[i].get("popKey") is not None else float("inf"), cards[i]["name"]))
            if live:
                cats.append((cat["name"], live))
        total = len({i for _, live in cats for i in live})
        body = ['<nav class="crumb"><a href="/">Log Pose</a> › Illustrators</nav>',
                '<h1>Illustrators</h1>',
                f'<p class="sub">{esc(clip(ill["blurb"], 400))}</p>',
                f'<p class="sub">{len(cats)} illustrators, {total} cards.</p>',
                '<p><a class="cta" href="/#illustrators">Browse Illustrators in the dex →</a></p>',
                '<p class="ill-index">' + " · ".join(
                    f'<a href="#{slug(n)}">{esc(n)}</a>&nbsp;({len(live)})' for n, live in cats) + '</p>']
        for n, live in cats:
            body.append(f'<h2 id="{slug(n)}">{esc(n)} <small>{len(live)} card{"s" if len(live) != 1 else ""}</small></h2>')
            body.append('<ul class="grid">')
            for i in live:
                c = cards[i]
                body.append(f'<li><a href="/card/{card_slug[i]}/">{card_img(c)}'
                            f'<b>{esc(c["name"])}</b><span>{esc(c["number"])} · {esc(c.get("pop") or "")}</span></a></li>')
            body.append("</ul>")
        ill_title = fit_title("One Piece TCG illustrators and their cards")
        ill_desc = meta_blurb(f"Every card on Log Pose grouped by illustrator: {len(cats)} illustrators and {total} cards, "
                              "with artwork taken from the manga credited to Eiichiro Oda.")
        jl = ld({"@context": "https://schema.org", "@type": "CollectionPage",
                 "name": "Illustrators", "description": ill_desc, "url": canon,
                 "isPartOf": {"@type": "WebSite", "name": NAME, "url": SITE + "/"}})
        page("/s/illustrators/", out_dir, title=esc(ill_title), desc=esc(ill_desc), canon=canon,
             ogtitle=esc(ill_title), jsonld=jl, body="\n".join(body))
        # In the sitemap as /illustrators/, where the Astro build publishes it (see BUILD_PAGES).

    # ---- character pages ------------------------------------------------
    if chars:
        for ch in chars:
            ranked = [i for i in ch["ranked"] if i in card_slug]
            extra = [i for i in ch["extra"] if i in card_slug]
            if not ranked and not extra:
                continue
            sl = char_slug[ch["name"]]
            canon = f"{SITE}/character/{sl}/"
            total = len(ranked) + len(extra)
            rarest = cards[ranked[0]] if ranked else None
            if rarest:
                desc = (f"{ch['name']}: {total} cards on Log Pose, rarest first. "
                        f"Scarcest is {rarest['number']}"
                        + (f" ({rarest.get('place')})" if rarest.get("place") else "")
                        + f" at {rarest.get('pop') or 'unpublished'}.")
            else:
                desc = f"{ch['name']}: {total} cards on Log Pose, main-set hits and promos with no published print run."
            desc = clip_words(desc, 155)
            body = [f'<nav class="crumb"><a href="/">Log Pose</a> › <a href="/characters/">Characters</a> › {esc(ch["name"])}</nav>',
                    f'<h1>{esc(ch["name"])}</h1>',
                    f'<p class="sub">{esc(clip(ch.get("blurb") or ch["name"] + " cards on Log Pose, rarest first.", 300))}</p>']
            def grid(ids):
                out = ['<ul class="grid">']
                for i in ids:
                    c = cards[i]
                    img = card_img(c)
                    pop = c.get("pop") or ""
                    counted = any(ch_.isdigit() for ch_ in pop)
                    out.append(f'<li data-no="{esc(c["number"])}" data-tier="{esc(c.get("place") or "")}">'
                               f'<a href="/card/{card_slug[i]}/">{img}<b>{esc(c["number"])}</b>'
                               f'<span>{esc(c.get("place") or "")}</span>'
                               + (f'<span class="pop">{esc(pop)}</span>' if counted
                                  else '<span class="pop" title="No count: Bandai never published enough to count it">no count</span>')
                               + "</a></li>")
                out.append("</ul>")
                return out
            if ranked:
                body.append(f"<h2>Championship cards, rarest first ({len(ranked)})</h2>")
                body.extend(grid(ranked))
            if extra:
                body.append(f"<h2>Main series and Iconic promos ({len(extra)})</h2>")
                body.append("<p>Booster pulls and handed-out promos. Bandai publishes no count for these.</p>")
                body.extend(grid(extra))
            body.append(f'<p><a class="cta" href="/#characters">Open the Character Index →</a></p>')
            jl = ld({"@context": "https://schema.org", "@type": "CollectionPage",
                     "name": f"{ch['name']} — every card", "description": desc, "url": canon,
                     "isPartOf": {"@type": "WebSite", "name": NAME, "url": SITE + "/"}})
            cover_id = next((i for i in ranked + extra if cards[i].get("image")), None)
            cover = cards[cover_id]["image"] if cover_id else ""
            ch_title = fit_title(f"{ch['name']} cards")
            # The share image here is a card, so describe that card rather
            # than using the site-wide alt text and dimensions.
            cover_extra = {}
            if cover_id:
                cc = cards[cover_id]
                cover_alt = f"{cc['name']} {cc['number']}" + (f" {cc['place']}" if cc.get("place") else "") + " card"
                cover_extra["ogextra"] = (og_extra(cover_alt, 800, 1000) if cc.get("kind") == "sheet"
                                          else og_extra(cover_alt, 630, 880))
            page(f"/character/{sl}/", out_dir,
                 title=esc(ch_title),
                 desc=esc(desc), canon=canon, ogtitle=esc(ch_title),
                 ogimage=(SITE + "/" + cover) if cover else OG_IMAGE,
                 jsonld=jl, body="\n".join(body), **cover_extra)
            urls.append((canon, "weekly", "0.8"))

        # index of characters
        body = ['<nav class="crumb"><a href="/">Log Pose</a> › Characters</nav>',
                "<h1>Every character in Log Pose</h1>",
                f'<p class="sub">All {len(char_slug)} characters with cards on the site. Each page lists that '
                "character's championship cards rarest first, then their main-set hits and promos.</p>",
                '<ul class="grid">']
        for ch in chars:
            ids = [i for i in ch["ranked"] + ch["extra"] if i in card_slug]
            if not ids:
                continue
            cover = next((cards[i]["image"] for i in ids if cards[i].get("image")), "")
            img = (f'<img src="/{esc(cover)}" alt="{esc(ch["name"])}" width="140" height="195" '
                   f'loading="lazy" decoding="async">') if cover else ""
            body.append(f'<li><a href="/character/{char_slug[ch["name"]]}/">{img}'
                        f'<b>{esc(ch["name"])}</b><span>{len(ids)} cards</span></a></li>')
        body.append("</ul>")
        chars_title = fit_title("One Piece TCG characters")
        chars_desc = "Every character with cards on Log Pose. Prize cards are ranked rarest first, then main-set hits and promos."
        page("/characters/", out_dir,
             title=esc(chars_title),
             desc=esc(chars_desc),
             canon=SITE + "/characters/", ogtitle=esc(chars_title),
             jsonld=ld({"@context": "https://schema.org", "@type": "CollectionPage",
                        "name": "Every character in Log Pose", "url": SITE + "/characters/"}),
             body="\n".join(body))
        urls.append((SITE + "/characters/", "weekly", "0.9"))

    # ---- index of every card -------------------------------------------
    by_tab = {}
    for cid, s in card_slug.items():
        by_tab.setdefault(cards[cid].get("tab") or "other", []).append(cid)
    body = ['<nav class="crumb"><a href="/">Log Pose</a> › All cards</nav>',
            "<h1>Every card in Log Pose</h1>",
            f'<p class="sub">All {len(card_slug)} cards on the site, with their documented population. '
            'Each links to its own page with the event-by-event count and the official sources behind it.</p>',
            '<p>Browse the same cards by <a href="/sets/">set</a>, '
            '<a href="/events/">event or prize set</a> and <a href="/tiers/">tier</a>.</p>']
    for tab in sorted(by_tab, key=lambda t: tabnames.get(t, t)):
        ids = sorted(by_tab[tab], key=lambda i: (cards[i]["name"], cards[i]["number"]))
        body.append(f'<h2>{esc(tabnames.get(tab, tab))} <span style="font:500 14px system-ui">({len(ids)})</span></h2><ul>')
        for i in ids:
            c = cards[i]
            body.append(f'<li><a href="/card/{card_slug[i]}/">{esc(c["name"])} · {esc(c["number"])}</a>'
                        f' — {esc(c.get("place") or "")} · {esc(c.get("pop") or "")}</li>')
        body.append("</ul>")
    cards_title = fit_title("Every One Piece TCG prize card")
    cards_desc = clip_words(
        f"All {len(card_slug)} One Piece TCG cards on Log Pose, each with its documented population.", 155)
    page("/cards/", out_dir,
         title=esc(cards_title),
         desc=esc(cards_desc),
         canon=SITE + "/cards/", ogtitle=esc(cards_title),
         jsonld=ld({"@context": "https://schema.org", "@type": "CollectionPage",
                    "name": "Every card in Log Pose", "url": SITE + "/cards/"}),
         body="\n".join(body))
    urls.append((SITE + "/cards/", "weekly", "0.9"))

    # ---- rarest cards ranking -------------------------------------------
    # The most linkable page on the site: a single ranked list is the thing
    # people cite and argue with, which is what earns inbound links.
    ranked = sorted(
        [i for i in card_slug if cards[i].get("popDoc")],
        key=lambda i: (cards[i]["popDoc"], cards[i]["name"]))
    if ranked:
        body = ['<nav class="crumb"><a href="/">Log Pose</a> › Rarest cards</nav>',
                "<h1>The rarest ONE PIECE Card Game cards, by documented population</h1>",
                '<p class="sub">Every card on Log Pose that has a documented population, ranked from fewest '
                'copies to most. Counts come from Bandai&rsquo;s own event and product pages; each card links to '
                'the working behind its number. Cards with no published print run are listed separately at '
                '<a href="/cards/">every card</a>.</p>',
                "<table><thead><tr><th>#</th><th>Card</th><th>Number</th><th>Tier</th><th class='n'>Documented copies</th></tr></thead><tbody>"]
        for n, i in enumerate(ranked, 1):
            c = cards[i]
            body.append(
                f"<tr><td class='n'>{n}</td>"
                f"<td><a href='/card/{card_slug[i]}/'>{esc(c['name'])}</a></td>"
                f"<td>{esc(c['number'])}</td><td>{esc(c.get('place') or '')}</td>"
                f"<td class='n'>{esc(c.get('pop') or '')}</td></tr>")
        body.append("</tbody></table>")
        body.append('<p><a class="cta" href="/#featured">Browse the chase cards →</a></p>')
        rare_title = fit_title("Rarest One Piece TCG cards")
        rare_desc = clip_words(
            f"{len(ranked)} One Piece TCG cards ranked by documented population, rarest first, "
            "counted from Bandai's event pages.", 155)
        page("/rarest/", out_dir,
             title=esc(rare_title),
             desc=esc(rare_desc),
             canon=SITE + "/rarest/", ogtitle=esc(rare_title),
             jsonld=ld({"@context": "https://schema.org", "@type": "Dataset",
                        "name": "ONE PIECE Card Game card populations",
                        "description": rare_desc,
                        "url": SITE + "/rarest/", "creator": {"@type": "Organization", "name": NAME, "url": SITE + "/"},
                        "isAccessibleForFree": True, "license": SITE + "/methodology/"}),
             body="\n".join(body))
        urls.append((SITE + "/rarest/", "weekly", "0.9"))

    # ---- questions page --------------------------------------------------
    qa = []
    if ranked:
        top = cards[ranked[0]]
        qa.append(("What is the rarest ONE PIECE Card Game card?",
                   "The rarest cards tracked here exist as a single copy each: the World Final trophy cards and the "
                   "Flame-Flame Fruit Coliseum champion trophies, each awarded to one player and never sold. "
                   "A figure with a plus sign, such as 8+, is different: it is a minimum, and more copies may exist."))
    pt = next((cards[i] for i in card_slug if cards[i]["number"] == "P-033"), None)
    if pt:
        qa.append(("How many textured finalist Luffy cards exist?",
                   f"The P-033 Monkey.D.Luffy from the Championship 2023 Event Pack Finalist Ver. sits at "
                   f"{pt.get('pop','')}. Only Top 32 finishers at the 2023 Finals received the pack, and it held "
                   "eleven textured cards, so the count is packs awarded divided across the card types."))
    qa += [
        ("What does a population count mean on Log Pose?",
         "It is the number of copies that can be accounted for from Bandai's published event and product pages: "
         "events run, multiplied by the copies awarded at each placement. A plus sign means the figure is a floor "
         "— copies exist that cannot be counted, usually from store-run events whose host list Bandai never "
         "published."),
        ("Are these numbers the same as PSA or Beckett population reports?",
         "No. Graded population reports count cards submitted for grading, and the same card can be counted twice "
         "if it is cracked and resubmitted. These figures count copies awarded at source, which is a different "
         "measure and usually a much smaller number."),
        ("What is a serial-numbered One Piece card?",
         "A card printed with its own number on the face, such as 047/700. Bandai has used them for Regionals, "
         "Treasure Cup and World Final prizes. Because the run size is printed on the card itself, these are the "
         "only ONE PIECE cards with a population that is certain rather than reconstructed."),
        ("Which One Piece cards are one-of-one?",
         "The World Final champion trophies from the 25-26 season onward are serial-numbered 1/1, as are the "
         "Flame-Flame Fruit Coliseum regional champion trophies. Each exists in a single copy for its region or "
         "placement."),
    ]
    body = ['<nav class="crumb"><a href="/">Log Pose</a> › Questions</nav>',
            "<h1>Questions about One Piece TCG card populations</h1>",
            '<p class="sub">How the counts on this site are built, and the questions collectors ask most. '
            'Every figure links to the card page that shows its working.</p>']
    for q, a in qa:
        body.append(f"<h2>{esc(q)}</h2><p>{esc(a)}</p>")
    body.append('<p>The counting rules are written out on the <a href="/methodology/">methodology</a> page.</p>')
    body.append('<p><a class="cta" href="/cards/">See every card and its population →</a></p>')
    q_title = fit_title("One Piece TCG population questions")
    q_desc = "What a Log Pose population count means, how it differs from PSA and Beckett, and which cards are one of one."
    page("/questions/", out_dir,
         title=esc(q_title),
         desc=esc(q_desc),
         canon=SITE + "/questions/", ogtitle=esc(q_title),
         jsonld=ld({"@context": "https://schema.org", "@type": "FAQPage",
                    "mainEntity": [{"@type": "Question", "name": q,
                                    "acceptedAnswer": {"@type": "Answer", "text": a}} for q, a in qa]}),
         body="\n".join(body))
    urls.append((SITE + "/questions/", "monthly", "0.8"))

    urls.extend(landings.render(landing_plan, out_dir, cards, card_slug))
    mainsets_path = os.path.join(out_dir, "s", "main-sets", "index.html")
    if os.path.isfile(mainsets_path):
        with open(mainsets_path, encoding="utf-8") as f:
            mainsets_html = f.read()
        mainsets_html, _changed = landings.link_mainsets(mainsets_html, landing_plan)
        with open(mainsets_path, "w", encoding="utf-8") as f:
            f.write(mainsets_html)
    report = landings.counts(landing_plan)
    print(f"sets       : {report['sets']} {report['set_families']}")
    print(f"events     : {report['events']} {report['event_groups']}")
    print(f"tiers      : {report['tiers']}")

    # ---- about and methodology (static copies of the home-app essays) ----
    about_title = fit_title("About Log Pose, an unofficial fan site")
    about_desc = "Log Pose is an unofficial One Piece TCG fan site for prize-card populations, grail chases and the sources behind every count."
    about_body = """
<nav class="crumb"><a href="/">Log Pose</a> › About</nav>
<h1>About Log Pose</h1>
<p class="sub">An unofficial fan reference for ONE PIECE Card Game prize cards.</p>
<p>Log Pose tracks how many copies exist of ONE PIECE Card Game prize cards. It grew out of an earlier community population report, and is meant to make those counts easy to find and follow for newcomers and long-time collectors alike. Alongside prize cards it lists the chase cards of every set and the best-known promo cards.</p>
<p>Every prize card from Regionals, National Finals, World Finals and Treasure Cups is tallied, including the side events held alongside them where extra copies were given out. The official source for each distribution is cited on the card's own page. Browse them under <a href="/cards/">All cards</a>, or see every source on the <a href="/citations/">Citations</a> page.</p>
<p>Official distributions are not the whole picture. As in other trading card games, some copies reach the market outside the events: spare cards printed in case one is damaged or lost. They are real cards, and how many exist is not known.</p>
<p>Grading-company population reports are not a reliable check either. Cards are often resubmitted in the hope of a higher grade, which counts the same copy more than once, and with populations this low a few resubmissions distort the report. Some cards have also been mislabeled by Beckett and PSA, with non-textured event cards recorded as textured finalist cards.</p>
<p>The number of leaked copies is not known and differs from card to card, so no allowance for leaks is added to any count on this site. Read every figure as the documented minimum.</p>
<p>How a count is built, and why it is not a PSA population, is on the <a href="/methodology/">methodology</a> page.</p>
<h2>Disclaimer</h2>
<p><strong>Unofficial fan project.</strong> One Piece TCG Log Pose is an independent, non-commercial fan site. It is not affiliated with, endorsed by, sponsored by, or in any way officially connected to Bandai Co., Ltd., Bandai Namco, Shueisha, Toei Animation, Eiichiro Oda, or any of their subsidiaries or affiliates.</p>
<p>ONE PIECE and the ONE PIECE CARD GAME, including all card names, card images, logos, characters and artwork, are the property of their respective owners. All such material appears here for identification, commentary and reference under fair use. No ownership is claimed over any of it. Population figures are our own research, compiled from the official event and product pages cited throughout the site.</p>
<p>Nothing here is financial or investment advice. Population counts are best-effort estimates from published sources and may be incomplete or wrong; do not treat them as a guarantee of scarcity or value when buying, selling or grading a card. If you are a rights holder and want something removed, message <a href="https://www.instagram.com/logpose.cards/" rel="noopener">@logpose.cards</a> on Instagram and we will take it down.</p>
""".strip()
    page("/about/", out_dir, title=esc(about_title), desc=esc(about_desc),
         canon=SITE + "/about/", ogtitle=esc(about_title), ogtype="website",
         jsonld=ld({"@context": "https://schema.org", "@type": "AboutPage",
                    "name": "About Log Pose", "description": about_desc,
                    "url": SITE + "/about/",
                    "isPartOf": {"@type": "WebSite", "name": NAME, "url": SITE + "/"}}),
         body=about_body)
    urls.append((SITE + "/about/", "monthly", "0.6"))

    method_title = fit_title("How Log Pose counts populations")
    method_desc = "Population counts come from Bandai's official event pages: events times copies awarded at each placement. A plus sign means the figure is a floor."
    method_body = """
<nav class="crumb"><a href="/">Log Pose</a> › Methodology</nav>
<h1>How Log Pose counts a population</h1>
<p class="sub">Documented print-run supply, counted from Bandai's own pages. Not a graded-population census and not a price.</p>
<p>Population counts come only from pages on en.onepiece-cardgame.com, the official English site run by Bandai. Secondary sources (news summaries of Bandai's announcements) are listed for context and never used as the sole basis for a number. Each card page carries its own numbered source list; the bracketed numbers in its event table and notes point to that list. Card images are Bandai's official prize images, used with their SAMPLE watermark intact, and remain © Eiichiro Oda / Shueisha / Bandai.</p>
<h2>The working</h2>
<ol>
<li>Open the official event page for every event series that lists the card (or its prize set) as a prize, and record the placement and copies per player.</li>
<li>Count every tournament on the official schedule for that series. Copies per event equal the number of players who reach that placement (Top 64 means 64, Top 16 means 16, Champion means 1).</li>
<li>Multiply, subtotal by region and by series, and add the series together.</li>
<li>Check every other official page from the same and later seasons — side-event prize walls, Finals, Store Championship — for the same card. List what adds copies without a number, and what was checked and ruled out.</li>
</ol>
<h2>What the number means</h2>
<p>It is the number of copies that can be accounted for from Bandai's published event and product pages: events run, multiplied by the copies awarded at each placement. A plus sign means the figure is a floor — copies exist that cannot be counted, usually from store-run events whose host list Bandai never published. Where Bandai does not publish a number, the page says unpublished instead of guessing.</p>
<p>Pack cards are an expected value: packs handed out, times cards per pack, divided by the number of card types in the pack. Those figures are marked with an approximation sign.</p>
<h2>Not a PSA or Beckett population</h2>
<p>Graded population reports count cards submitted for grading, and the same card can be counted twice if it is cracked and resubmitted. These figures count copies awarded at source, which is a different measure and usually a much smaller number. Grading companies have also mislabeled some prints (a non-textured event card filed as a textured finalist), so a graded pop is not a check on the count here.</p>
<p>Leaks happen, as they do in every trading card game: extra copies made in case one is damaged, which later reach the market. How many is not known and it differs from card to card, so no allowance for leaks is added to the number on the card.</p>
<p>Who keeps the site, and the disclaimer that goes with an unofficial fan project, is on the <a href="/about/">about</a> page.</p>
""".strip()
    page("/methodology/", out_dir, title=esc(method_title), desc=esc(method_desc),
         canon=SITE + "/methodology/", ogtitle=esc(method_title), ogtype="article",
         jsonld=ld({"@context": "https://schema.org", "@type": "WebPage",
                    "name": "How Log Pose counts populations", "description": method_desc,
                    "url": SITE + "/methodology/",
                    "isPartOf": {"@type": "WebSite", "name": NAME, "url": SITE + "/"}}),
         body=method_body)
    urls.append((SITE + "/methodology/", "monthly", "0.6"))

    # ---- support, privacy, terms ----------------------------------------
    # Plain-language pages. Keep them factual: the privacy page has to match
    # what the site really does (no accounts, no forms, no ads; three display
    # preferences in localStorage; Cloudflare hosting; self-hosted fonts).
    updated = "December 2, 2026"
    contact = ('Message Log Pose on Instagram: '
               '<a href="https://www.instagram.com/logpose.cards/" rel="noopener">@logpose.cards</a>.')

    def info_page(path, title, desc, crumb, body):
        t = fit_title(title)
        page(path, out_dir, title=esc(t), desc=esc(desc), canon=SITE + path, ogtitle=esc(t), ogtype="website",
             jsonld=ld({"@context": "https://schema.org", "@type": "WebPage", "name": title, "description": desc,
                        "url": SITE + path, "isPartOf": {"@type": "WebSite", "name": NAME, "url": SITE + "/"}}),
             body=f'<nav class="crumb"><a href="/">Log Pose</a> › {crumb}</nav>\n' + body.strip())
        urls.append((SITE + path, "yearly", "0.3"))

    info_page("/support/", "Log Pose support and corrections",
              "How to reach Log Pose, report a wrong population count or a missing card, and fix common problems on the site.",
              "Support", f"""
<h1>Support</h1>
<p class="sub">Questions, corrections and problems with the site.</p>
<h2>Get in touch</h2>
<p>Email <a href="mailto:usersupport@logpose.cards">usersupport@logpose.cards</a>. {contact} We read every message, though as a two-person fan project replies can take a few days.</p>
<h2>Report a wrong count or a missing card</h2>
<p>Corrections are welcome and they make the site better. To help us check quickly, send:</p>
<ul>
<li>the card name and number (for example, OP15-092) and a link to its page here;</li>
<li>what you believe the right figure or detail is;</li>
<li>the source — ideally the official Bandai event or product page it comes from.</li>
</ul>
<p>How counts are built, and what we do and do not count, is on the <a href="/methodology/">methodology</a> page.</p>
<h2>Common problems</h2>
<dl>
<dt>Images are blank</dt><dd>Reload the page. If a card still shows an empty frame, close the tab and open <a href="/">logpose.cards</a> again, then tell us which card it was.</dd>
<dt>A link says page not found</dt><dd>Some card addresses changed as the site grew. Find the card from <a href="/cards/">All cards</a> or its <a href="/sets/">set</a>.</dd>
<dt>A number looks out of date</dt><dd>Ongoing seasons are counted event by event as they are played, so the figure can change. A plus sign means at least this many; ongoing seasons may still add to it.</dd>
</dl>
<h2>Rights holders</h2>
<p>If you own rights in anything shown here and want it changed or removed, message us at either account above and we will act on it promptly.</p>
""")

    info_page("/privacy/", "Log Pose privacy policy",
              "What Log Pose does and does not collect: no ads and no tracking cookies. Browsing needs no account; optional accounts store only what you add to them.",
              "Privacy", f"""
<h1>Privacy</h1>
<p class="sub">Last updated {updated}.</p>
<p>Log Pose is a fan reference site. This page says, in plain words, what happens to information when you use logpose.cards.</p>
<h2>Browsing without an account</h2>
<p>You can read every page without signing in, and when you do we collect nothing that identifies you. The site has no advertising and no tracking or advertising cookies. We do not sell or share personal information.</p>
<h2>If you create an account</h2>
<p>Accounts are optional and are for people aged 18 or over. An account stores only what is needed to make its features work:</p>
<ul>
<li><strong>Sign-in.</strong> You sign in with Google or Discord. We ask them only to confirm who you are, and we keep one thing from the answer: an ID number for your account with them, so we can recognise you next time. We never see your password. We do not ask for your email address, and we do not keep your name, picture or anything else Google or Discord may send along.</li>
<li><strong>Your profile.</strong> The username you choose, whether your account is public or private, a short bio, an Instagram name and a references link if you add them, and a Beta Tester mark if you joined before launch.</li>
<li><strong>Your lists.</strong> The cards on your wishlist, on your Looking to buy list and in your collection, with the grade you give each owned card.</li>
<li><strong>Alerts.</strong> A note for you when a card on your Looking to buy list is added to the collection of a collector you can be matched with, or is listed for sale. Alerts are deleted after 60 days.</li>
<li><strong>Your listings.</strong> For each card you list for sale: the photo you upload, the price, and whether you accept trades.</li>
<li><strong>Connections.</strong> Chat requests and your answers to them, friend requests and friends, accounts you have blocked, and the messages you send and receive in chats.</li>
<li><strong>Reports.</strong> If you report an account or a listing, what you wrote and which account, chat or listing it concerns.</li>
</ul>
<h2>Who can see your account</h2>
<p>A <strong>private</strong> account cannot be found in search. Only friends you have accepted can see its lists and links, and it gets chat requests only with those friends. A <strong>public</strong> account can be found by other signed-in members, who can see its lists and links.</p>
<p>A chat request is sent when a card on one member's Looking to buy list is in another member's collection. Wishlist cards do not send chat requests. It goes to both people, names the card and shows each of them the other's username. Requests are only created between two public accounts, or between two friends.</p>
<p><strong>Listings are public.</strong> When you list a card for sale, the listing appears on that card's page and on the Marketplace, where anyone can see it, including visitors who are not signed in. It shows your username, your photo of the card, its grade, your price and whether you accept trades. This is true for private accounts too: the listing shows your username, while your profile and lists stay hidden from everyone but your friends. A signed-in member who is interested can send you a chat request about the listing, which shows you their username; a chat opens only if you accept. Before a photo is uploaded your browser shrinks and re-saves it, which removes the location and device details that phones add to photos. Taking a listing down, or removing the card from your collection, deletes the listing and its photo.</p>
<p><strong>Collections.</strong> If your account is public, your username, bio, the number of cards you own and a few of those cards can appear in Collections, a page where signed-in members browse public profiles in random order. Private accounts never appear there.</p>
<p>Apart from listings, nothing in an account is shown to visitors who are not signed in, and the account pages are kept out of search engines.</p>
<h2>Chats</h2>
<p>A chat opens only when both people accept a request. Messages are stored in our database so they can be delivered; they are private to the two of you but are not end-to-end encrypted. We read a chat only when one of the two people in it reports it, in order to look into that report.</p>
<h2>Deleting your account</h2>
<p>You can delete your account at any time from its Profile tab. That removes your profile, lists, listings and their photos, friends, blocks and chats, including the other person's copy of each chat. Reports you sent or received are kept without your account attached.</p>
<h2>Cookies and the captcha</h2>
<p>Signing in sets cookies that keep you signed in for up to 30 days. They are used for nothing else and are removed when you sign out. Creating an account requires a captcha, Cloudflare Turnstile, to confirm you are a person; Cloudflare checks signals from your browser and your IP address to do that. Account information is stored in a Cloudflare database.</p>
<h2>What is saved on your device</h2>
<p>The site remembers three display choices — how lists are sorted and which view you last used — in your browser's local storage, so they are still set when you come back. They stay on your device, are never sent to us, and disappear if you clear your browser's site data.</p>
<h2>Hosting and visitor statistics</h2>
<p>The site is delivered by Cloudflare. Like any web host, Cloudflare's servers handle technical details of each request — such as IP address, browser type and the page requested — in order to deliver pages and protect the site from abuse. Cloudflare also gives us aggregate statistics, such as how many visits a page had and which countries or sites they came from. Those statistics do not let us identify individual visitors and are not used for advertising. Cloudflare's own policy is at <a href="https://www.cloudflare.com/privacypolicy/" rel="noopener">cloudflare.com/privacypolicy</a>.</p>
<h2>Fonts and outside links</h2>
<p>Typefaces are served from this site; your browser makes no font request to Google. Card pages also link to outside sites, including Bandai's official pages and Instagram; once you follow a link, that site's own privacy policy applies.</p>
<h2>Changes and contact</h2>
<p>If the site ever starts collecting anything more, this page will be updated before that happens. Questions: {contact}</p>
""")

    info_page("/terms/", "Log Pose terms of use",
              "Terms for using Log Pose: an unofficial fan reference whose population figures are research, not official Bandai numbers or financial advice.",
              "Terms", f"""
<h1>Terms of use</h1>
<p class="sub">Last updated {updated}.</p>
<p>Log Pose is a free, unofficial fan reference. By using logpose.cards you agree to the points below.</p>
<h2>An unofficial fan project</h2>
<p>Log Pose is not affiliated with, endorsed by, sponsored by or connected to Bandai, Shueisha, Toei Animation or Eiichiro Oda. ONE PIECE and related names, card images and artwork belong to their respective owners and are shown here only to identify the cards being discussed.</p>
<h2>The figures are research, not official numbers</h2>
<p>Population counts are our own tallies from the official sources cited on each page, following the rules on the <a href="/methodology/">methodology</a> page. They are not Bandai figures and not a grading-company population report. They can be incomplete or wrong, and leaked or uncounted copies exist. Nothing here is financial advice or a guarantee of scarcity or value — check the sources yourself before buying, selling or grading a card.</p>
<h2>Using the data</h2>
<p>You are welcome to quote figures and link to any page; please credit Log Pose and link the page you used. Please do not copy the dataset wholesale, republish it as your own, or present these figures as official.</p>
<h2>Accounts</h2>
<p>Accounts are optional and free. To have one you must be 18 or older, and each person may have one account. Choose a username that is not offensive and does not pretend to be someone else.</p>
<p>List only cards you really own, and be honest about their grade. Do not use chats, friend requests, listings or profile links to harass, spam, scam, threaten or advertise, or for anything illegal. You are responsible for what you post and for the links you add to your profile.</p>
<p>You can block or report any account, and report any listing. We may remove content, including listings and photos, or suspend or delete an account, that breaks these terms. You can delete your own account at any time from its Profile tab.</p>
<h2>Trades between members</h2>
<p><strong>Trade at your own risk.</strong> Always do a thorough reference check before sending any money or cards. Log Pose is not financially responsible for any transaction that happens through the platform.</p>
<p>Log Pose only introduces collectors to each other. The Marketplace is a noticeboard of cards that members say they have for sale; it is not a shop. We are not a seller, broker, auction house or escrow service. We do not take payments or fees, hold money or cards, or take any part in a sale or trade. We do not verify who members are, that they own the cards they list, that a photo or grade is genuine, or the references they link to. Any deal you make is between you and the other person, at your own risk; check references and use a payment method with buyer protection.</p>
<h2>Listings</h2>
<p>You may list a card for sale only if you own it and have it in hand. The photo must be your own photo of that actual card, showing nothing but the card or its slab, and the grade and price must be honest. Listings and their photos are public. Prices are asking prices in US dollars set by the seller; Log Pose does not set, check or guarantee them, and a listing is not an offer that Log Pose makes. Take a listing down once the card is sold or no longer available. A listing does not let anyone message you directly: an interested member sends a chat request, and a chat opens only if you accept it.</p>
<h2>No warranty</h2>
<p>The site is provided as is. We try to keep it accurate and online, but we may change, correct or remove anything at any time, and we are not liable for decisions made using it.</p>
<h2>Changes and contact</h2>
<p>These terms may be updated; the date above shows the latest version. Questions, corrections and removal requests go through the <a href="/support/">support</a> page.</p>
""")

    # ---- account page -------------------------------------------------------
    # The islands (sections of the ledger) each card is filed under, for the filters in the
    # account section. A card can sit on more than one island.
    def section_cards(node, out):
        if isinstance(node, dict):
            for key, val in node.items():
                if key == "cards" and isinstance(val, list):
                    out.update(c if isinstance(c, str) else c.get("id") for c in val)
                else:
                    section_cards(val, out)
        elif isinstance(node, list):
            for val in node:
                section_cards(val, out)
        return out
    island_keys = [k for k in tabnames if k in data["secs"] and not data["secs"][k].get("dynamic")]
    island_list = [[k, tabnames[k]] for k in island_keys]
    card_islands = {}
    for k in island_keys:
        for cid in section_cards(data["secs"][k], set()):
            card_islands.setdefault(cid, []).append(k)
    for cid, c in cards.items():
        if c.get("tab") in island_keys and c["tab"] not in card_islands.setdefault(cid, []):
            card_islands[cid].append(c["tab"])

    acct_title = "Your account | Log Pose"
    acct_html = SHELL.format(
        title=esc(acct_title), desc="Your Log Pose account: wishlist, looking to buy, collection, listings, chat requests, chats and friends.",
        canon=SITE + "/account/", ogtitle=esc(acct_title), ogtype="website", ogimage=OG_IMAGE, jsonld="",
        ogextra=og_extra(OG_ALT, 1200, 630),
        body="""<nav class="crumb"><a href="/">Log Pose</a> › Account</nav>
<link rel="stylesheet" href="/assets/account.css">
<div id="lp-account" data-islands="%s"><noscript>The account section needs JavaScript.</noscript><p class="sub">Loading your account…</p></div>
<script src="/assets/account-app.js" defer></script>""" % esc(json.dumps(island_list, ensure_ascii=False, separators=(",", ":"))))
    acct_canon = '<link rel="canonical" href="' + SITE + '/account/">\n'
    assert acct_canon in acct_html
    acct_html = acct_html.replace(acct_canon, '<meta name="robots" content="noindex">\n', 1)
    os.makedirs(os.path.join(out_dir, "account"), exist_ok=True)
    with open(os.path.join(out_dir, "account", "index.html"), "w", encoding="utf-8") as f:
        f.write(acct_html)

    # ---- marketplace ------------------------------------------------------
    # Every card members have listed for sale. The listings come from the
    # accounts API, so the page itself is a shell that /assets/listings.js fills.
    mk_title = "Marketplace: ONE PIECE prize cards for sale | Log Pose"
    mk_desc = ("ONE PIECE Card Game prize cards listed for sale by collectors on Log Pose, each with the seller's "
               "own photo, grade and asking price.")
    page("/marketplace/", out_dir, title=esc(mk_title), desc=esc(mk_desc), canon=SITE + "/marketplace/",
         ogtitle=esc(mk_title), ogtype="website",
         jsonld=ld({"@context": "https://schema.org", "@type": "CollectionPage", "name": "Log Pose Marketplace",
                    "description": mk_desc, "url": SITE + "/marketplace/",
                    "isPartOf": {"@type": "WebSite", "name": NAME, "url": SITE + "/"}}),
         body="""<nav class="crumb"><a href="/">Log Pose</a> › Marketplace</nav>
<h1>Marketplace</h1>
<p class="sub">Cards that Log Pose members have listed for sale, each with the seller's own photo, the grade and an asking price.</p>
<p>Anyone can browse. To contact a seller, <a href="/account/">sign in</a> and send a chat request from the listing; a chat opens only if the seller accepts. To sell, add the card to your collection and press <strong>List for sale</strong> on it.</p>
<div id="lp-market" data-islands="%s"><noscript>The Marketplace needs JavaScript to show listings.</noscript><p class="sub">Loading listings…</p></div>
<script src="/assets/listings.js" defer></script>""" % esc(json.dumps(island_list, ensure_ascii=False, separators=(",", ":"))))
    urls.append((SITE + "/marketplace/", "daily", "0.5"))

    # ---- socials ----------------------------------------------------------
    so_title = "Log Pose socials: Instagram, YouTube, TikTok, X and Reddit"
    so_desc = "Follow Log Pose, the social and data ecosystem for the ONE PIECE Card Game, on Instagram, YouTube, TikTok, X and Reddit."
    rows = []
    for nm, handle, url in SOCIALS:
        if url:
            rows.append(f'<li><a href="{esc(url)}" target="_blank" rel="me noopener"><b>{esc(nm)}</b><span>{esc(handle)}</span><i aria-hidden="true">\u2197</i></a></li>')
        else:
            rows.append(f'<li><div><b>{esc(nm)}</b><span>Coming soon</span></div></li>')
    page("/socials/", out_dir, title=esc(so_title), desc=esc(so_desc), canon=SITE + "/socials/",
         ogtitle=esc(so_title), ogtype="website",
         jsonld=ld({"@context": "https://schema.org", "@type": "Organization", "@id": SITE + "/#org", "name": NAME,
                    "url": SITE + "/", "sameAs": [u.rstrip("/") for _, _, u in SOCIALS if u]}),
         body="""<nav class="crumb"><a href="/">Log Pose</a> \u203a Socials</nav>
<h1>Socials</h1>
<p class="sub">Follow Log Pose for new cards, population updates and the rarest pulls.</p>
<ul class="socials">
%s
</ul>
<p class="sub">These are the only official Log Pose accounts.</p>""" % "\n".join(rows))
    urls.append((SITE + "/socials/", "monthly", "0.4"))

    # ---- collections ------------------------------------------------------
    # A shuffled showcase of public collector profiles. Like every profile it is
    # for signed-in members, so the page is a shell that /assets/collections.js
    # fills, and it is kept out of search engines.
    col_title = "Collections: public collector profiles | Log Pose"
    col_html = SHELL.format(
        title=esc(col_title), desc="Browse the public profiles of Log Pose collectors and the ONE PIECE prize cards they own.",
        canon=SITE + "/collections/", ogtitle=esc(col_title), ogtype="website", ogimage=OG_IMAGE, jsonld="",
        ogextra=og_extra(OG_ALT, 1200, 630),
        body="""<nav class="crumb"><a href="/">Log Pose</a> › Collections</nav>
<h1>Collections</h1>
<p class="sub">Public collector profiles: who they are, what they collect, and a look at their cards. Shuffle to meet someone new.</p>
<div id="lp-collections"><noscript>Collections needs JavaScript.</noscript><p class="sub">Loading collections…</p></div>
<script src="/assets/collections.js" defer></script>""")
    col_canon = '<link rel="canonical" href="' + SITE + '/collections/">\n'
    assert col_canon in col_html
    col_html = col_html.replace(col_canon, '<meta name="robots" content="noindex">\n', 1)
    os.makedirs(os.path.join(out_dir, "collections"), exist_ok=True)
    with open(os.path.join(out_dir, "collections", "index.html"), "w", encoding="utf-8") as f:
        f.write(col_html)

    # ---- 404 page ---------------------------------------------------------
    # wrangler serves this for every unmatched URL. It used to be a full copy
    # of the app, which answered dead links with the homepage under the
    # homepage's title. A real not-found page is clearer for people and for
    # search engines. It is not indexable and has no canonical.
    nf_title = "Page not found | Log Pose"
    nf_desc = "This page is not on Log Pose. Find the card from the full card list, its set or its character."
    nf_html = SHELL.format(
        title=esc(nf_title), desc=esc(nf_desc), canon=SITE + "/", ogtitle=esc(nf_title), ogtype="website",
        ogimage=OG_IMAGE, jsonld="",
        ogextra=og_extra(OG_ALT, 1200, 630),
        body="""<h1>Page not found</h1>
<p class="sub">That address is not on the site.</p>
<p>The link may be old or mistyped. Some card addresses changed as the site grew, so the card you want is most likely still here:</p>
<ul>
<li><a href="/cards/">All cards</a>, with search and filters</li>
<li><a href="/sets/">Sets</a>, <a href="/events/">chase sets</a> and <a href="/tiers/">tiers</a></li>
<li><a href="/characters/">Characters</a> and the <a href="/rarest/">rarest cards</a></li>
</ul>
<p><a href="/"><strong>Open the Log Pose home page →</strong></a></p>""")
    canon_tag = '<link rel="canonical" href="' + SITE + '/">\n'
    assert canon_tag in nf_html
    nf_html = nf_html.replace(canon_tag, '<meta name="robots" content="noindex">\n', 1)
    with open(os.path.join(out_dir, "404.html"), "w", encoding="utf-8") as f:
        f.write(nf_html)

    # ---- redirects for renamed card URLs --------------------------------
    # Previous 301s are kept, so a later rebuild still serves the old paths
    # after their directories have been removed.
    live = set(card_slug.values())
    pairs = {}  # source path -> destination path, both with the spelling we emit

    def add_redirect(src, dest):
        src = "/" + src.strip("/")
        dest = "/" + dest.strip("/") + "/"
        if src.rstrip("/") == dest.rstrip("/"):
            return
        pairs[src] = dest
        if not src.endswith("/"):
            pairs[src + "/"] = dest

    prev = os.path.join(out_dir, "_redirects")
    kept_other = []
    if os.path.isfile(prev):
        for line in open(prev, encoding="utf-8"):
            parts = line.split()
            if len(parts) >= 3 and parts[-1] in ("301", "302") and parts[0].startswith("/card/") and parts[1].startswith("/card/"):
                add_redirect(parts[0], parts[1])
            elif line.strip() and not line.startswith("# Former card"):
                kept_other.append(line.rstrip("\n"))
    moved = []
    for old, new in redirects:
        if not old or old == new or old in live:
            continue
        moved.append((old, new))
        add_redirect(f"/card/{old}", f"/card/{new}")
        old_dir = os.path.join(out_dir, "card", old)
        if os.path.isdir(old_dir):
            shutil.rmtree(old_dir)
    # Collapse A → B → C into A → C so a rebuilt slug does not strand the first URL.
    def final_dest(dest, seen=None):
        seen = seen or set()
        while dest in pairs and dest not in seen:
            seen.add(dest)
            dest = pairs[dest]
        return dest
    resolved = {}
    for src, dest in pairs.items():
        dest = final_dest(dest)
        src_slug = src.strip("/").split("/")[-1]
        dest_slug = dest.strip("/").split("/")[-1]
        if src.rstrip("/") == dest.rstrip("/"):
            continue
        if dest_slug in live and src_slug not in live:
            resolved[src] = dest if dest.endswith("/") else dest + "/"
    redir_lines = []
    if kept_other:
        redir_lines.extend(kept_other)
        redir_lines.append("")
    redir_lines.append("# Former card URLs. Numeric -2/-3 suffixes now use the set name.")
    for src in sorted(resolved):
        redir_lines.append(f"{src} {resolved[src]} 301")
    with open(prev, "w", encoding="utf-8") as f:
        f.write("\n".join(redir_lines) + "\n")

    os.makedirs(os.path.join(out_dir, "assets"), exist_ok=True)
    with open(os.path.join(out_dir, "assets", "card-slugs.js"), "w", encoding="utf-8") as f:
        f.write("var CARD_SLUGS = " + json.dumps(card_slug, ensure_ascii=False, separators=(",", ":")) + ";\n")
    sync_data_asset(out_dir)
    index = {cid: {"n": c.get("name", ""), "no": c.get("number", ""), "p": c.get("place", ""),
                   "i": c.get("image", ""), "s": card_slug.get(cid, ""), "t": card_islands.get(cid, []),
                   **({"a": c["artist"]} if c.get("artist") else {})}
             for cid, c in cards.items()}
    with open(os.path.join(out_dir, "assets", "cards-index.json"), "w", encoding="utf-8") as f:
        json.dump(index, f, ensure_ascii=False, separators=(",", ":"))

    # ---- sitemap --------------------------------------------------------
    # Google ignores <changefreq> and <priority> but does read <lastmod>, and
    # uses it to decide what to recrawl. Stamp every URL with the build date.
    import datetime
    lm = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d")
    out = ['<?xml version="1.0" encoding="UTF-8"?>',
           '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
           f"  <url><loc>{SITE}/</loc><lastmod>{lm}</lastmod>"
           f"<changefreq>weekly</changefreq><priority>1.0</priority></url>"]
    for p in BUILD_PAGES:
        urls.append((SITE + p, "weekly", "0.7"))
    for cid, c in cards.items():
        if c.get("kind") == "sheet":
            urls.append((f"{SITE}/card/{cid}/", "monthly", "0.5"))
    for u, freq, pri in urls:
        out.append(f"  <url><loc>{u}</loc><lastmod>{lm}</lastmod>"
                   f"<changefreq>{freq}</changefreq><priority>{pri}</priority></url>")
    out.append("</urlset>")
    with open(os.path.join(out_dir, "sitemap.xml"), "w", encoding="utf-8") as f:
        f.write("\n".join(out) + "\n")

    print(f"card pages : {len(card_slug)}")
    print(f"redirects  : {len(moved)}")
    print(f"sections   : {sum(1 for t, s in secs.items() if not s.get('dynamic'))}")
    print(f"sitemap    : {len(urls) + 1} urls")


if __name__ == "__main__":
    if len(sys.argv) >= 2 and sys.argv[1] == "--catalog":
        import json as _json
        import landings
        _built, _report = landings.apply_catalog(sys.argv[2], sys.argv[3])
        print(_json.dumps({k: v for k, v in _report.items() if k != "broken_links"}, indent=2))
        if _report["problems"] or _report["broken_count"] or _report["missing_card_files"] or _report["card_links_missed"]:
            print("broken sample:", _report["broken_links"][:15])
            raise SystemExit(1)
    else:
        main(sys.argv[1], sys.argv[2])
