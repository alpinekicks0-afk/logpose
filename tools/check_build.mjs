// Checks that the built site (./dist) still says what the Python tools wrote
// (./public): the same pages, each with the same title, description,
// canonical address, robots rule, share tags and structured data. Then checks
// that every internal link and image in ./dist points at something that exists.
//
//   node tools/check_build.mjs
import fs from "node:fs";
import path from "node:path";
import { parse } from "node-html-parser";

const SRC = path.resolve("public"), OUT = path.resolve("dist");
const pages = (root) => {
  const out = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!e.isDirectory() || (dir === root && ["img", "assets", "_astro"].includes(e.name))) continue;
      const full = path.join(dir, e.name);
      if (fs.existsSync(path.join(full, "index.html"))) out.push(path.relative(root, full));
      walk(full);
    }
  };
  walk(root);
  return out.sort();
};
const head = (file) => {
  const h = parse(fs.readFileSync(file, "utf8")).querySelector("head");
  const meta = (sel) => h.querySelector(sel)?.getAttribute("content") ?? "";
  const tags = h.querySelectorAll("meta").filter((m) => /^(og:|twitter:)/.test(m.getAttribute("property") ?? m.getAttribute("name") ?? ""))
    .map((m) => (m.getAttribute("property") ?? m.getAttribute("name")) + "=" + m.getAttribute("content")).sort().join("\n");
  return {
    title: h.querySelector("title")?.text ?? "",
    description: meta('meta[name="description"]'),
    canonical: h.querySelector('link[rel="canonical"]')?.getAttribute("href") ?? "",
    robots: meta('meta[name="robots"]'),
    tags,
    jsonld: h.querySelectorAll('script[type="application/ld+json"]').map((s) => JSON.stringify(JSON.parse(s.innerHTML))).join("\n"),
  };
};

let problems = 0;
const report = (msg) => { problems++; if (problems <= 40) console.log("  " + msg); };

const before = pages(SRC), after = new Set(pages(OUT));
// Ten sections are no longer built as pages (Illustrators moved to /illustrators/): their addresses redirect to the Cards page with the matching filter ticked.
const retired = new Set(["world-finals", "national-finals", "regionals", "treasure-cup", "serialized", "special-tournaments", "store-championship", "main-sets", "iconic-promos", "illustrators"].map((s) => "s/" + s));
for (const p of before) if (!after.has(p) && !retired.has(p)) report(`missing from the build: /${p}/`);
for (const p of retired) if (after.has(p)) report(`still built, should redirect: /${p}/`);
// Pages the build adds on its own: Featured, Citations, one page per uncut sheet,
// each card's full data page (/card/<slug>/data/), and one page per Events section (/events/<section>/).
const added = (p) => p === "featured" || p === "citations" || p === "glossary" || p === "illustrators" || /^card\/sheet-/.test(p) || /^card\/[^/]+\/data$/.test(p) || /^events\/[^/]+$/.test(p);
console.log(`pages: ${before.length} written by the tools, ${after.size} built (${[...after].filter(added).length} added by the build)`);
for (const p of after) if (!before.includes(p) && !added(p)) report(`built but not in ./public: /${p}/`);

for (const p of ["", ...before]) {
  const a = path.join(SRC, p, "index.html"), b = path.join(OUT, p, "index.html");
  if (!fs.existsSync(b)) continue;
  const x = head(a), y = head(b);
  for (const k of Object.keys(x)) {
    // The home page is rebuilt from scratch; only its title, description and canonical are carried over.
    if (p === "" && !["title", "description", "canonical"].includes(k)) continue;
    // Red Bull is filed under Special Tournaments only, so Iconic Promos no longer names it.
    if (p === "s/iconic-promos" && x[k].replaceAll("Nike, Red Bull and PSA", "Nike and PSA") === y[k]) continue;
    // The build shows the Main Sets section as Main Series.
    // The build shows Main Sets as "Main series" and Iconic Promos as "Iconic promos", and links Illustrators at /illustrators/.
    if (x[k].replace(/Main Sets/gi, "Main series").replaceAll("Iconic Promos", "Iconic promos") === y[k]) continue;
    if (x[k] !== y[k]) report(`/${p ? p + "/" : ""} ${k} differs`);
  }
}

const exists = (url) => {
  const clean = decodeURIComponent(url.split("#")[0].split("?")[0]);
  if (clean.startsWith("/api/")) return true;
  const file = path.join(OUT, clean);
  return fs.existsSync(clean.endsWith("/") ? path.join(file, "index.html") : file);
};
const redirects = new Set(fs.readFileSync(path.join(OUT, "_redirects"), "utf8").split("\n").map((l) => l.split(/\s+/)[0]).filter((s) => s.startsWith("/")));
let links = 0;
for (const p of ["", ...after]) {
  const doc = parse(fs.readFileSync(path.join(OUT, p, "index.html"), "utf8"));
  for (const [sel, attr] of [["a[href]", "href"], ["img[src]", "src"], ["script[src]", "src"], ["link[href]", "href"]]) {
    for (const el of doc.querySelectorAll(sel)) {
      const url = el.getAttribute(attr);
      if (!url.startsWith("/") || url.startsWith("//")) continue;
      links++;
      if (!exists(url) && !redirects.has(url.split("#")[0])) report(`/${p ? p + "/" : ""} links to ${url}, which does not exist`);
    }
  }
}
console.log(`links: ${links} internal links and files checked`);
console.log(problems ? `${problems} problem(s)` : "all good");
process.exit(problems ? 1 : 0);
