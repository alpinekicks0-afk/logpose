/* Log Pose Collections: a shuffled showcase of public collector profiles.
   Only accounts set to public are ever sent here, and like every profile the
   showcase is for signed-in members. Everything a member wrote (username, bio)
   is put on the page with textContent, never as HTML. */
(function () {
  "use strict";
  try {
    var root = document.getElementById("lp-collections");
    if (!root) return;
    var signedIn = /(?:^|;\s*)lp_in=1(?:;|$)/.test(document.cookie);

    var css =
      ".lpc{--sea:#fff;--gold:#a3a3a3;--gold-hi:#fafafa;--ink:#fff;--rule:rgba(255,255,255,0.1);--muted:#ababab;font:15px/1.45 var(--font-sans,system-ui,sans-serif);color:var(--ink)}" +
      ".lpc [hidden]{display:none!important}" +
      ".lpc a{color:#a6a6a6}" +
      ".lpc-bar{display:flex;flex-wrap:wrap;gap:10px 16px;align-items:center;justify-content:space-between;margin:18px 0 6px}" +
      ".lpc-b{font:600 14px/1.2 var(--font-sans,system-ui,sans-serif);padding:10px 16px;border-radius:999px;border:1px solid var(--sea);background:var(--sea);color:#000;cursor:pointer;text-decoration:none;display:inline-block}" +
      ".lpc a.lpc-b{color:#000}" +
      ".lpc-b.ghost,.lpc a.lpc-b.ghost{background:transparent;color:var(--sea)}" +
      ".lpc-b[disabled]{opacity:.55;cursor:default}" +
      ".lpc-muted{color:var(--muted);font-size:14px;margin:6px 0}" +
      ".lpc-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:16px;margin:14px 0}" +
      ".lpc-card{display:flex;flex-direction:column;gap:10px;background:#111;border:1px solid var(--rule);border-radius:16px;padding:14px}" +
      ".lpc-top{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline}" +
      ".lpc-name{font:600 19px/1.2 var(--font-sans,system-ui,sans-serif);color:var(--ink);text-decoration:none;overflow-wrap:anywhere}" +
      ".lpc a.lpc-name{color:var(--ink)}" +
      ".lpc-beta{font:600 10.5px/1.5 var(--font-sans,system-ui,sans-serif);letter-spacing:.08em;text-transform:uppercase;padding:2px 8px;border-radius:999px;background:var(--sea);color:var(--gold);border:1px solid var(--gold);white-space:nowrap}" +
      ".lpc-you{font:600 11.5px/1.5 var(--font-sans,system-ui,sans-serif);padding:2px 8px;border-radius:999px;border:1px solid var(--rule);color:var(--muted)}" +
      ".lpc-count{color:var(--muted);font-size:13.5px}" +
      ".lpc-bio{font:16px/1.45 var(--font-sans,system-ui,sans-serif);margin:0;overflow-wrap:anywhere}" +
      ".lpc-strip{display:grid;grid-template-columns:repeat(6,1fr);gap:6px;margin-top:auto}" +
      ".lpc-strip a{display:block;border-radius:5px;overflow:hidden;background:#000;aspect-ratio:5/7}" +
      ".lpc-strip img{display:block;width:100%;height:100%;object-fit:cover}" +
      ".lpc-more{align-self:flex-start;font:600 13.5px/1.2 var(--font-sans,system-ui,sans-serif)}" +
      ".lpc-err{color:#e7e7e7;background:#000;border:1px solid #5d5d5d;border-radius:12px;padding:8px 12px;font-size:14px;margin:10px 0}" +
      "@media (max-width:520px){.lpc-grid{grid-template-columns:1fr}}";
    var st = document.createElement("style");
    st.textContent = css;
    document.head.appendChild(st);
    root.classList.add("lpc");

    function el(tag, cls, text) {
      var e = document.createElement(tag);
      if (cls) e.className = cls;
      if (text != null) e.textContent = text;
      return e;
    }
    function link(cls, text, href) { var a = el("a", cls, text); a.href = href; return a; }
    function profile(name) { return "/account/?u=" + encodeURIComponent(name); }

    root.textContent = "";
    if (!signedIn) {
      root.appendChild(el("p", null, "Collections shows the public profiles of Log Pose collectors: who they are, what they say about themselves, and the cards they own."));
      // While sign-in is switched off, say so plainly; a sign-in button would lead nowhere.
      if (document.documentElement.getAttribute("data-signin") === "off") {
        root.appendChild(el("p", "lpc-muted", "Collections will open when accounts are switched on."));
      } else {
      var p = el("p");
      p.appendChild(link("lpc-b", "Sign in to browse collections", "/account/?next=" + encodeURIComponent(location.pathname)));
      root.appendChild(p);
      root.appendChild(el("p", "lpc-muted", "Profiles are shown to signed-in members only. An account is free and takes a minute."));
      }
      return;
    }

    var index = {};
    var shuffle = el("button", "lpc-b", "⤮ Shuffle"); shuffle.type = "button";
    shuffle.title = "Show the collectors in a new random order";
    var status = el("span", "lpc-muted", "Loading collections…");
    var bar = el("div", "lpc-bar"); bar.appendChild(status); bar.appendChild(shuffle);
    var grid = el("div", "lpc-grid");
    var foot = el("p", "lpc-muted");
    root.appendChild(bar); root.appendChild(grid); root.appendChild(foot);

    function draw(items) {
      grid.textContent = "";
      status.textContent = !items.length ? "No public collections yet." : items.length + (items.length === 1 ? " public collector" : " public collectors");
      shuffle.hidden = items.length < 2;
      items.forEach(function (u) {
        var card = el("article", "lpc-card");
        card.setAttribute("data-user", u.username);
        var top = el("div", "lpc-top");
        top.appendChild(link("lpc-name", u.username, profile(u.username)));
        if (u.betaTester) top.appendChild(el("span", "lpc-beta", "Beta tester"));
        if (u.you) top.appendChild(el("span", "lpc-you", "You"));
        card.appendChild(top);
        card.appendChild(el("div", "lpc-count", u.cards + (u.cards === 1 ? " card" : " cards") + (u.selling ? " · " + u.selling + " for sale" : "")));
        if (u.bio) card.appendChild(el("p", "lpc-bio", u.bio));
        var strip = el("div", "lpc-strip");
        u.preview.forEach(function (id) {
          var c = index[id];
          if (!c || !c.i) return;
          var a = link(null, "", profile(u.username)), img = el("img");
          img.src = "/" + c.i; img.alt = c.n + " " + c.no; img.loading = "lazy"; a.title = c.n + " " + c.no;
          a.appendChild(img); strip.appendChild(a);
        });
        if (strip.firstChild) card.appendChild(strip);
        card.appendChild(link("lpc-more", "View collection →", profile(u.username)));
        grid.appendChild(card);
      });
      foot.textContent = "";
      foot.appendChild(document.createTextNode("Only accounts set to public appear here. You can change that, and write your bio, in "));
      foot.appendChild(link(null, "your profile", "/account/#profile"));
      foot.appendChild(document.createTextNode("."));
    }
    function load() {
      shuffle.disabled = true;
      return fetch("/api/collections", { credentials: "same-origin", headers: { "X-Requested-With": "logpose" } })
        .then(function (res) { return res.json().catch(function () { return {}; }).then(function (d) { if (!res.ok) { var e = new Error(d.message || "Something went wrong."); e.status = res.status; throw e; } return d; }); })
        .then(function (d) { shuffle.disabled = false; draw(d.items || []); })
        .catch(function (e) {
          shuffle.disabled = false;
          if (e.status === 401) { location.href = "/account/?next=" + encodeURIComponent(location.pathname); return; }
          status.textContent = "";
          var n = el("div", "lpc-err", "Collections could not be loaded just now. Please try again in a moment."); n.setAttribute("role", "alert");
          grid.textContent = ""; grid.appendChild(n);
        });
    }
    shuffle.addEventListener("click", load);
    fetch("/assets/cards-index.json").then(function (r) { return r.json(); }).catch(function () { return {}; })
      .then(function (ix) { index = ix; return load(); });
  } catch (e) { /* never let this break the page */ }
})();
