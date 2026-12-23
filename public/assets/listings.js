/* Log Pose listings: cards that members have put up for sale.
   - The "Listings" box on every card page and on the card view in the app.
   - The Marketplace page (/marketplace/), which shows every listing.
   Anyone can see listings. Only a signed-in member can send the seller a chat
   request, and a chat opens only if the seller accepts it.
   Everything a member wrote is put on the page with textContent, never as HTML,
   and the whole file is wrapped so a failure here can never break the page. */
(function () {
  "use strict";
  if (window.LPListings) return;
  window.LPListings = true;
  try {
    var css =
      ".lpl{--sea:#fff;--gold:#a3a3a3;--gold-hi:#fafafa;--ink:#fff;--rule:rgba(255,255,255,0.1);--muted:#ababab;--rum:#c1c1c1;font:15px/1.45 var(--font-sans,system-ui,sans-serif);color:var(--ink);text-align:left}" +
      ".lpl [hidden]{display:none!important}" +
      ".lpl-box{border:1px solid var(--rule);border-radius:16px;background:#111;padding:14px 16px;margin:20px 0}" +
      ".lpl-head{display:flex;flex-wrap:wrap;gap:6px 12px;align-items:baseline;justify-content:space-between;margin-bottom:4px}" +
      ".lpl-head b{font:600 19px/1.2 var(--font-sans,system-ui,sans-serif);color:var(--ink)}" +
      ".lpl-n{display:inline-block;min-width:22px;margin-left:8px;padding:2px 7px;border-radius:999px;background:var(--sea);color:#000;font:600 12px/1.4 var(--font-sans,system-ui,sans-serif);text-align:center;vertical-align:2px}" +
      ".lpl a{color:#a6a6a6}" +
      ".lpl-muted{color:var(--muted);font-size:14px;margin:6px 0}" +
      ".lpl-none{font:600 16px/1.3 var(--font-sans,system-ui,sans-serif);color:var(--ink);margin:8px 0 4px}" +
      "details.lp-listings>.body.lpl{display:block}" +
      "details.lp-listings .lpl-rows{margin-top:0}" +
      "details.lp-listings .lpl-row:first-child{border-top:0;padding-top:4px}" +
      ".lpl-rows{list-style:none;margin:8px 0 0;padding:0}" +
      ".lpl-row{display:grid;grid-template-columns:64px 1fr auto;gap:6px 14px;align-items:center;padding:12px 0;border-top:1px solid var(--rule);margin:0}" +
      ".lpl-ph{display:block;padding:0;border:0;background:#000;border-radius:6px;overflow:hidden;cursor:zoom-in;width:64px;aspect-ratio:3/4}" +
      ".lpl-ph img{display:block;width:100%;height:100%;object-fit:cover}" +
      ".lpl-price{font:600 19px/1.2 var(--font-mono,ui-monospace,Menlo,monospace);color:var(--gold-hi)}" +
      ".lpl-grade{font:600 12px/1.3 var(--font-sans,system-ui,sans-serif);color:var(--sea);margin-left:8px;white-space:nowrap}" +
      ".lpl-tag{display:inline-block;padding:2px 8px;border-radius:999px;font:600 11.5px/1.5 var(--font-sans,system-ui,sans-serif);border:1px solid var(--rule);background:rgba(0,0,0,0.5);color:var(--ink);white-space:nowrap}" +
      ".lpl-tag.trade{background:#000;border-color:#383838;color:#cccccc}" +
      ".lpl-who{color:var(--muted);font-size:13.5px;margin-top:3px}" +
      ".lpl-who b{color:var(--ink)}" +
      ".lpl-act{display:flex;flex-direction:column;gap:5px;align-items:flex-end;text-align:right}" +
      ".lpl-b{font:600 13px/1.2 var(--font-sans,system-ui,sans-serif);padding:8px 13px;border-radius:999px;border:1px solid var(--sea);background:var(--sea);color:#000;cursor:pointer;text-decoration:none;display:inline-block;white-space:nowrap}" +
      ".lpl a.lpl-b{color:#000}" +
      ".lpl-b.ghost,.lpl a.lpl-b.ghost{background:transparent;color:var(--sea)}" +
      ".lpl-b[disabled]{opacity:.55;cursor:default}" +
      ".lpl-sent{font:600 13px/1.3 var(--font-sans,system-ui,sans-serif);color:#adadad}" +
      ".lpl-link{font:13px/1.3 var(--font-sans,system-ui,sans-serif);color:var(--muted);background:none;border:0;padding:0;text-decoration:underline;cursor:pointer}" +
      ".lpl-link.danger{color:var(--rum)}" +
      ".lpl-err{color:#e7e7e7;background:#000;border:1px solid #5d5d5d;border-radius:12px;padding:7px 11px;font-size:14px;margin:8px 0}" +
      ".lpl-risk{background:#000;border:1px solid var(--rule);border-left:4px solid var(--rum);border-radius:12px;padding:9px 13px;font-size:14px;line-height:1.5;margin:12px 0 2px}" +
      ".lpl-report{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:8px;align-items:flex-start}" +
      ".lpl-report textarea{flex:1 1 220px;min-height:56px;font:15px/1.3 var(--font-sans,system-ui,sans-serif);padding:8px 10px;border:1px solid rgba(255,255,255,0.35);border-radius:12px;background:#000}" +
      "@media (max-width:520px){.lpl-row{grid-template-columns:64px 1fr}.lpl-act{grid-column:1/-1;flex-direction:row;flex-wrap:wrap;align-items:center;justify-content:flex-start;text-align:left;gap:8px 14px}}" +
      /* marketplace */
      ".lpl-tools{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:16px 0 4px}" +
      ".lpl-tools input,.lpl-tools select{font:16px/1.3 var(--font-sans,system-ui,sans-serif);padding:9px 11px;border:1px solid rgba(255,255,255,0.35);border-radius:12px;background:#000;color:var(--ink)}" +
      ".lpl-tools input{flex:1 1 220px;min-width:0}" +
      ".lpl-chips{display:flex;flex-wrap:wrap;gap:6px;margin:12px 0 4px}" +
      ".lpl-chip{font:600 13px/1 var(--font-sans,system-ui,sans-serif);padding:7px 11px;border-radius:999px;border:1px solid var(--rule);background:#111;color:var(--ink);cursor:pointer}" +
      ".lpl-chip .n{margin-left:6px;font-weight:500;opacity:.65}" +
      ".lpl-chip.on{background:var(--sea);color:#000;border-color:var(--sea)}" +
      ".lpl-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,200px));gap:14px;margin:16px 0}" +
      ".lpl-tools select{appearance:none;-webkit-appearance:none;border-radius:999px;padding:9px 34px 9px 14px;font-size:14px;font-weight:500;background:#000 url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' fill='none' stroke='%23aaa' stroke-width='2' stroke-linecap='round' stroke-linejoin='round' viewBox='0 0 24 24'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\") no-repeat right 12px center}" +
      ".lpl-tools input{border-radius:999px;padding-left:16px}" +
      ".lpl-tile{display:flex;flex-direction:column;gap:6px;background:#111;border:1px solid var(--rule);border-radius:16px;padding:10px}" +
      ".lpl-tile .lpl-ph{width:100%}" +
      ".lpl-tile .t{font:600 15px/1.25 var(--font-sans,system-ui,sans-serif);color:var(--ink);text-decoration:none}" +
      ".lpl-tile .m{color:var(--muted);font:12px/1.35 var(--font-mono,ui-monospace,Menlo,monospace);margin-bottom:auto}" +
      ".lpl-tile .lpl-grade{display:block;margin:3px 0 0}" +
      ".lpl-tile .lpl-who .d{display:block}" +
      ".lpl-tile .lpl-who .sep{display:none}" +
      ".lpl-tile .lpl-act{flex-direction:column;align-items:stretch;text-align:center;margin-top:2px}" +
      ".lpl-tile .lpl-b{text-align:center}" +
      ".lpl-tile .lpl-report{flex-direction:column;align-items:stretch}" +
      ".lpl-tile .lpl-report textarea{flex:none}" +
      "@media (max-width:520px){.lpl-grid{grid-template-columns:repeat(2,1fr);gap:10px}.lpl-tile{padding:8px}.lpl-price{font-size:17px}}" +
      /* full-size photo */
      ".lpl-zoom{position:fixed;inset:0;z-index:9999;background:rgba(255,255,255,0.9);display:flex;align-items:center;justify-content:center;padding:16px;cursor:zoom-out}" +
      ".lpl-zoom img{max-width:100%;max-height:100%;border-radius:12px;box-shadow:0 12px 40px rgba(255,255,255,0.18)}" +
      ".lpl-zoom button{position:absolute;top:12px;right:12px;font:600 15px/1 var(--font-sans,system-ui,sans-serif);padding:10px 14px;border-radius:999px;border:1px solid rgba(0,0,0,0.6);background:rgba(255,255,255,0.8);color:#000;cursor:pointer}";
    var st = document.createElement("style");
    st.textContent = css;
    document.head.appendChild(st);

    // ---- helpers -------------------------------------------------------------
    function el(tag, cls, text) {
      var e = document.createElement(tag);
      if (cls) e.className = cls;
      if (text != null) e.textContent = text;
      return e;
    }
    function add(parent) {
      for (var i = 1; i < arguments.length; i++) {
        var c = arguments[i];
        if (c == null || c === false) continue;
        parent.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
      }
      return parent;
    }
    function link(cls, text, href) { var a = el("a", cls, text); a.href = href; return a; }
    function button(cls, text) { var b = el("button", cls, text); b.type = "button"; return b; }
    function api(path, method, body) {
      var init = { method: method || "GET", credentials: "same-origin", headers: { "X-Requested-With": "logpose" } };
      if (body !== undefined) { init.headers["Content-Type"] = "application/json"; init.body = JSON.stringify(body); }
      return fetch(path, init).then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          if (!res.ok) { var e = new Error(data.message || "Something went wrong."); e.status = res.status; throw e; }
          return data;
        });
      });
    }
    function money(cents) {
      var whole = Math.floor(cents / 100), rest = cents % 100;
      return "$" + String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (rest ? "." + (rest < 10 ? "0" : "") + rest : "");
    }
    function gradeLabel(g) {
      if (g.grader === "raw") return "Raw";
      if (g.grader === "psa") return "PSA " + g.grade;
      return g.grade === "BL" ? "BGS 10 Black Label" : "BGS " + g.grade;
    }
    function listed(ts) {
      var days = Math.floor((Date.now() / 1000 - ts) / 86400);
      if (days < 1) return "listed today";
      if (days === 1) return "listed yesterday";
      if (days < 30) return "listed " + days + " days ago";
      return "listed " + new Date(ts * 1000).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
    }
    function photoUrl(it, small) { return "/api/listings/" + it.id + "/photo?v=" + it.v + (small ? "&s=t" : ""); }
    function signInHref() { return "/account/?next=" + encodeURIComponent(location.pathname); }

    function zoom(src, alt) {
      var box = el("div", "lpl-zoom"), img = el("img"), close = button(null, "Close ✕");
      img.src = src; img.alt = alt;
      box.setAttribute("role", "dialog"); box.setAttribute("aria-label", alt);
      function shut() { if (box.parentNode) box.parentNode.removeChild(box); document.removeEventListener("keydown", onKey); }
      function onKey(ev) { if (ev.key === "Escape") shut(); }
      box.addEventListener("click", shut);
      document.addEventListener("keydown", onKey);
      add(box, img, close);
      document.body.appendChild(box);
      close.focus();
    }
    function photo(it, alt) {
      var b = button("lpl-ph"), img = el("img");
      img.src = photoUrl(it, true); img.alt = alt; img.loading = "lazy";
      b.title = "See the seller's photo full size";
      b.addEventListener("click", function () { zoom(photoUrl(it, false), alt); });
      b.appendChild(img);
      return b;
    }
    function tradeTag(it) {
      return el("span", "lpl-tag" + (it.trades ? " trade" : ""), it.trades ? "Open to trades" : "Cash only");
    }
    function sellerLine(it) {
      var p = el("div", "lpl-who");
      add(p, "Seller: ");
      // A private seller shows a username only: there is no profile to open.
      if (it.sellerLink) p.appendChild(link(null, it.seller, "/account/?u=" + encodeURIComponent(it.seller)));
      else p.appendChild(el("b", null, it.seller));
      add(p, el("span", "sep", " · "), el("span", "d", listed(it.at)));
      return p;
    }

    // What a visitor can do with one listing. `ctx` = { viewer, reload(), host (where notes go) }.
    function actions(it, ctx) {
      var box = el("div", "lpl-act");
      function fail(e) {
        var n = el("div", "lpl-err", e.message); n.setAttribute("role", "alert");
        box.appendChild(n);
        setTimeout(function () { if (n.parentNode) n.parentNode.removeChild(n); }, 6000);
      }
      if (it.mine) {
        add(box, el("span", "lpl-sent", "Your listing"), link("lpl-b ghost", "Edit listing", "/account/#list/" + it.entry));
        return box;
      }
      if (!ctx.viewer) {
        // While sign-in is switched off there is nothing to sign in to, so no prompt is shown.
        if (document.documentElement.getAttribute("data-signin") === "off") return box;
        var s = link("lpl-b", "Sign in to contact", signInHref());
        s.title = "Sign in to send the seller a chat request";
        box.appendChild(s);
        return box;
      }
      if (it.state === "chat") {
        box.appendChild(link("lpl-b", "Message seller", "/account/#chat/" + it.chatId));
      } else if (it.state === "sent") {
        var cancel = button("lpl-link", "Cancel request");
        cancel.addEventListener("click", function () {
          cancel.disabled = true;
          api("/api/listings/" + it.id + "/interest", "DELETE").then(ctx.reload).catch(function (e) { cancel.disabled = false; fail(e); });
        });
        add(box, el("span", "lpl-sent", "✓ Chat request sent"), cancel);
      } else {
        var ask = button("lpl-b", "Send chat request");
        ask.title = "The seller gets a chat request with your username. A chat opens if they accept.";
        ask.addEventListener("click", function () {
          ask.disabled = true;
          api("/api/listings/" + it.id + "/interest", "POST", {}).then(function (r) {
            if (r.state === "chat" && r.chatId) { location.href = "/account/#chat/" + r.chatId; return; }
            return ctx.reload();
          }).catch(function (e) { ask.disabled = false; fail(e); });
        });
        box.appendChild(ask);
      }
      var report = button("lpl-link", "Report");
      report.addEventListener("click", function () { reportForm(it, ctx, report); });
      box.appendChild(report);
      if (ctx.viewer.isAdmin) {
        var rm = button("lpl-link danger", "Take down (keeper)");
        rm.addEventListener("click", function () {
          rm.disabled = true;
          api("/api/listings/" + it.id, "DELETE").then(ctx.reload).catch(function (e) { rm.disabled = false; fail(e); });
        });
        box.appendChild(rm);
      }
      return box;
    }

    function reportForm(it, ctx, opener) {
      var host = ctx.host(it);
      if (!host || host.querySelector(".lpl-report")) return;
      var form = el("form", "lpl-report"), text = el("textarea"), send = el("button", "lpl-b", "Send report"), cancel = button("lpl-b ghost", "Cancel");
      text.maxLength = 1000; text.placeholder = "What is wrong with this listing?"; text.setAttribute("aria-label", "What is wrong with this listing?");
      send.type = "submit";
      cancel.addEventListener("click", function () { host.removeChild(form); });
      form.addEventListener("submit", function (ev) {
        ev.preventDefault();
        send.disabled = true;
        api("/api/reports", "POST", { username: it.seller, reason: text.value, listingId: it.id }).then(function () {
          form.textContent = "";
          form.appendChild(el("span", "lpl-sent", "Report sent. Thank you."));
          opener.hidden = true;
        }).catch(function (e) {
          send.disabled = false;
          var n = el("div", "lpl-err", e.message); form.appendChild(n);
          setTimeout(function () { if (n.parentNode) n.parentNode.removeChild(n); }, 6000);
        });
      });
      add(form, text, send, cancel);
      host.appendChild(form);
      text.focus();
    }

    function risk() {
      var d = el("div", "lpl-risk");
      d.setAttribute("role", "note");
      add(d, el("b", null, "Trade at your own risk. "),
        "Always do a thorough reference check before sending any money or cards. Log Pose takes no part in, and is not financially responsible for, any sale or trade. ",
        link(null, "Terms", "/terms/"), ".");
      return d;
    }

    // ---- the Listings section on a card ---------------------------------------
    // Every card has one. On the card pages it is a box; in the app it is one of
    // the card's fold-out sections (`fold` is that <details> element). With
    // nothing for sale it says "No listings".
    function countLabel(n) { return !n ? "No listings" : n + (n === 1 ? " listing" : " listings"); }
    function cardBox(slot, cardId, fold) {
      if (!cardId || slot.getAttribute("data-done") === cardId) return;
      slot.setAttribute("data-done", cardId);
      var hint = null, body = slot, first = true;
      if (fold) {
        hint = el("span", "hint", "");
        body = el("div", "body lpl");
        add(slot, add(el("summary"), "Listings ", hint), body);
        body.appendChild(el("p", "lpl-muted", "Loading listings…"));
      } else {
        slot.classList.add("lpl");
      }
      function load() {
        return api("/api/listings?card=" + encodeURIComponent(cardId)).then(draw);
      }
      function draw(d) {
        body.textContent = "";
        var box = body;
        if (fold) {
          hint.textContent = countLabel(d.items.length);
          if (first && d.items.length) slot.open = true;   // open by itself when there is something to see
          first = false;
        } else {
          box = el("section", "lpl-box");
          box.setAttribute("aria-label", "Listings for this card");
          var head = el("div", "lpl-head"), title = el("b", null, "Listings");
          if (d.items.length) title.appendChild(el("span", "lpl-n", String(d.items.length)));
          add(head, title, link(null, "Marketplace →", "/marketplace/"));
          box.appendChild(head);
        }

        var rows = {};
        if (!d.items.length) {
          box.appendChild(el("p", "lpl-none", "No listings"));
        } else {
          var ul = el("ul", "lpl-rows");
          d.items.forEach(function (it) {
            var li = el("li", "lpl-row");
            li.setAttribute("data-listing", String(it.id));
            var mid = el("div"), top = el("div");
            add(top, el("span", "lpl-price", money(it.price)), el("span", "lpl-grade", gradeLabel(it)));
            add(mid, top, tradeTag(it), sellerLine(it));
            add(li, photo(it, "Seller's photo of this card"), mid,
              actions(it, { viewer: d.viewer, reload: load, host: function (x) { return rows[x.id]; } }));
            rows[it.id] = li;
            ul.appendChild(li);
          });
          box.appendChild(ul);
        }

        // Offer "list yours" to someone who owns a copy that is not listed yet.
        var foot = el("p", "lpl-muted");
        var spare = d.viewer && d.viewer.owned ? d.viewer.owned.filter(function (o) { return !o.listing; }) : [];
        if (spare.length) {
          add(foot, "You own this card. ", link(null, "List yours for sale", "/account/#list/" + spare[0].id), ".");
        } else if (!d.viewer) {
          if (document.documentElement.getAttribute("data-signin") === "off") { /* no sign-in prompt while sign-in is off */ }
          else add(foot, "Own this card? ", link(null, "Sign in", signInHref()), " to list yours for sale.");
        } else if (!d.viewer.owned || !d.viewer.owned.length) {
          add(foot, "Own this card? Add it to your collection, then list it for sale from there.");
        }
        if (fold) add(foot, foot.firstChild ? " " : "", link(null, "See every listing in the Marketplace", "/marketplace/"), ".");
        if (foot.firstChild) box.appendChild(foot);
        if (d.items.length) box.appendChild(risk());
        if (!fold) slot.appendChild(box);
      }
      load().catch(function () {
        // On a card page, leave what the page already shows. In the app, say so in the section.
        if (fold) { body.textContent = ""; body.appendChild(el("p", "lpl-muted", "Listings could not be loaded just now. Please try again in a moment.")); }
      });
    }

    Array.prototype.forEach.call(document.querySelectorAll(".lp-listings[data-card]"), function (slot) {
      cardBox(slot, slot.getAttribute("data-card"));
    });

    // The app draws a card into #ledger; add the Listings section each time it does.
    var ledger = document.getElementById("ledger");
    if (ledger && window.MutationObserver) {
      var currentCard = function (detail) {
        // The app marks the card it has drawn. The other two are fallbacks for older copies of the page.
        var marked = detail.getAttribute("data-lp-card");
        if (marked) return marked;
        try { if (typeof onCard !== "undefined" && onCard) return String(onCard); } catch (e) {}
        var h = history.state;
        return h && h.kind === "card" && h.id ? String(h.id) : "";
      };
      var check = function () {
        try {
          var detail = ledger.querySelector(".detail");
          if (!detail || detail.querySelector(".lp-listings")) return;
          var id = currentCard(detail);
          if (!id) return;
          var slot = el("details", "fold lp-listings");
          // First of the card's fold-out sections, right under the card's facts.
          var before = null, kids = detail.children;
          for (var i = 0; i < kids.length; i++) { if (kids[i].tagName === "DETAILS") { before = kids[i]; break; } }
          detail.insertBefore(slot, before);
          cardBox(slot, id, true);
        } catch (e) {}
      };
      new MutationObserver(check).observe(ledger, { childList: true });
      check();
    }

    // ---- the Marketplace page ---------------------------------------------------
    var market = document.getElementById("lp-market");
    if (market) {
      market.classList.add("lpl");
      var islands = [];
      try { islands = JSON.parse(market.getAttribute("data-islands") || "[]"); } catch (e) {}
      var M = { items: [], viewer: null, index: {}, island: "", sort: "new", term: "", only: "", shown: 60 };

      var search = el("input"); search.type = "search"; search.placeholder = "Search listings by card name or number";
      search.setAttribute("aria-label", "Search listings by card name or number");
      var sort = el("select"); sort.setAttribute("aria-label", "Sort listings");
      [["new", "Newest first"], ["low", "Price: low to high"], ["high", "Price: high to low"]].forEach(function (o) {
        var op = el("option", null, o[1]); op.value = o[0]; sort.appendChild(op);
      });
      var only = el("select"); only.setAttribute("aria-label", "Cash or trades");
      [["", "Cash or trades"], ["trade", "Open to trades"], ["cash", "Cash only"]].forEach(function (o) {
        var op = el("option", null, o[1]); op.value = o[0]; only.appendChild(op);
      });
      var tools = add(el("div", "lpl-tools"), search, sort, only);
      var chips = el("div", "lpl-chips"); chips.setAttribute("role", "group"); chips.setAttribute("aria-label", "Filter by series");
      var status = el("p", "lpl-muted");
      var grid = el("div", "lpl-grid");
      var more = button("lpl-b ghost", "Show more listings");
      var sell = el("p", "lpl-muted");
      market.textContent = "";
      add(market, risk(), tools, chips, status, grid, more, sell);
      more.hidden = true;

      var card = function (id) { return M.index[id] || { n: "Unknown card", no: id, p: "", s: "", t: [] }; };
      var matches = function () {
        var term = M.term.toLowerCase();
        var out = M.items.filter(function (it) {
          var c = card(it.cardId);
          if (M.island && (c.t || []).indexOf(M.island) < 0) return false;
          if (M.only === "trade" && !it.trades) return false;
          if (M.only === "cash" && it.trades) return false;
          return !term || (c.n + " " + c.no + " " + c.p + " " + it.seller).toLowerCase().indexOf(term) >= 0;
        });
        if (M.sort === "low") out.sort(function (a, b) { return a.price - b.price || b.at - a.at; });
        else if (M.sort === "high") out.sort(function (a, b) { return b.price - a.price || b.at - a.at; });
        return out;
      };
      var drawChips = function () {
        chips.textContent = "";
        var counts = {};
        M.items.forEach(function (it) { (card(it.cardId).t || []).forEach(function (k) { counts[k] = (counts[k] || 0) + 1; }); });
        if (M.island && !counts[M.island]) M.island = "";
        var present = islands.filter(function (i) { return counts[i[0]]; });
        chips.hidden = !present.length;
        var chip = function (key, label, n) {
          var on = M.island === key, b = button("lpl-chip" + (on ? " on" : ""), label);
          b.setAttribute("aria-pressed", on ? "true" : "false");
          b.appendChild(el("span", "n", String(n)));
          b.addEventListener("click", function () { M.island = key; M.shown = 60; draw(); });
          return b;
        };
        chips.appendChild(chip("", "All", M.items.length));
        present.forEach(function (i) { chips.appendChild(chip(i[0], i[1], counts[i[0]])); });
      };
      var tiles = {};
      var draw = function () {
        drawChips();
        var list = matches();
        grid.textContent = ""; tiles = {};
        tools.hidden = !M.items.length;
        status.textContent = !M.items.length ? "Nothing is listed for sale yet. Be the first: list a card from your collection."
          : !list.length ? "No listings match that." : list.length + (list.length === 1 ? " listing" : " listings");
        list.slice(0, M.shown).forEach(function (it) {
          var c = card(it.cardId), t = el("div", "lpl-tile");
          t.setAttribute("data-listing", String(it.id));
          var name = c.s ? link("t", c.n, "/card/" + c.s + "/") : el("span", "t", c.n);
          var pr = add(el("div", "pr"), el("span", "lpl-price", money(it.price)), el("span", "lpl-grade", gradeLabel(it)));
          add(t, photo(it, "Seller's photo of " + c.n + " " + c.no), name, el("div", "m", c.no + (c.p ? " · " + c.p : "")),
            pr, add(el("div"), tradeTag(it)), sellerLine(it),
            actions(it, { viewer: M.viewer, reload: load, host: function (x) { return tiles[x.id]; } }));
          tiles[it.id] = t;
          grid.appendChild(t);
        });
        more.hidden = list.length <= M.shown;
        sell.textContent = "";
        if (M.viewer) add(sell, "Selling a card? Open ", link(null, "your collection", "/account/#collection"), " and press List for sale on it.");
        else if (document.documentElement.getAttribute("data-signin") === "off") { /* no sign-in prompt while sign-in is off */ }
        else add(sell, "Selling a card? ", link(null, "Sign in", signInHref()), ", add it to your collection and press List for sale.");
      };
      var load = function () {
        return api("/api/listings").then(function (d) { M.items = d.items; M.viewer = d.viewer; draw(); });
      };
      search.addEventListener("input", function () { M.term = search.value.trim(); M.shown = 60; draw(); });
      sort.addEventListener("change", function () { M.sort = sort.value; draw(); });
      only.addEventListener("change", function () { M.only = only.value; M.shown = 60; draw(); });
      more.addEventListener("click", function () { M.shown += 60; draw(); });

      status.textContent = "Loading listings…";
      fetch("/assets/cards-index.json").then(function (r) { return r.json(); }).catch(function () { return {}; })
        .then(function (index) { M.index = index; return load(); })
        .catch(function () { status.textContent = "Listings could not be loaded just now. Please try again in a moment."; });
    }
  } catch (e) { /* never let listings break a page */ }
})();
