/* Log Pose accounts: the small part that runs on every page.
   - Puts Wishlist / Looking to buy / Collection buttons on card pages and on the card view in the app.
   - Shows a count on the Account link when something is waiting for you.
   (The Listings box on card pages is a separate file, listings.js.)
   From this file, visitors who are not signed in never cause a request to the accounts API:
   the "lp_in" cookie is only a hint that a session exists (the session itself
   is in an HttpOnly cookie this script cannot read).
   Everything is wrapped so that a failure here can never break the page. */
(function () {
  "use strict";
  try {
    var signedIn = /(?:^|;\s*)lp_in=1(?:;|$)/.test(document.cookie);

    var css = ".lp-actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:12px 0 4px;font:600 13px/1.2 var(--font-sans,system-ui,sans-serif)}" +
      ".lp-actions:empty{display:none}" +
      ".lp-actions .lp-b{font:inherit;padding:7px 12px;border-radius:999px;border:1px solid #fff;background:#fff;color:#000;cursor:pointer;text-decoration:none;display:inline-block}" +
      ".lp-actions .lp-b.on{background:#464646;border-color:#464646;color:#fff}" +
      ".lp-actions .lp-b.ghost{background:transparent;color:#fff}" +
      ".lp-actions .lp-b[disabled]{opacity:.55;cursor:default}" +
      ".lp-actions select{font:inherit;font-weight:400;padding:6px 8px;border-radius:12px;border:1px solid rgba(255,255,255,0.4);background:#000;color:#fff}" +
      ".lp-actions .lp-note{font-weight:400;color:#ababab;flex-basis:100%}" +
      ".lp-actions .lp-note a{color:inherit}" +
      ".lp-count{display:inline-block;min-width:17px;margin-left:6px;padding:1px 5px;border-radius:999px;background:#c1c1c1;color:#000;font:600 11px/1.4 var(--font-sans,system-ui,sans-serif);text-align:center;vertical-align:1px}";
    var st = document.createElement("style");
    st.textContent = css;
    document.head.appendChild(st);

    function el(tag, cls, text) {
      var e = document.createElement(tag);
      if (cls) e.className = cls;
      if (text != null) e.textContent = text;
      return e;
    }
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
    function gradeLabel(g) {
      if (g.grader === "raw") return "Raw";
      if (g.grader === "psa") return "PSA " + g.grade;
      return g.grade === "BL" ? "BGS 10 Black Label" : "BGS " + g.grade;
    }
    function gradeSelect() {
      var sel = el("select"), g;
      sel.setAttribute("aria-label", "Grade");
      function opt(v, label) { var o = el("option", null, label); o.value = v; sel.appendChild(o); }
      opt("raw:", "Raw (ungraded)");
      for (g = 10; g >= 1; g--) opt("psa:" + g, "PSA " + g);
      opt("bgs:BL", "BGS 10 Black Label");
      for (g = 10; g >= 1; g -= 0.5) opt("bgs:" + g, "BGS " + g);
      return sel;
    }

    // ---- the buttons ---------------------------------------------------------
    function signedOutButtons(slot) {
      slot.textContent = "";
      var next = "/account/?next=" + encodeURIComponent(location.pathname);
      var w = el("a", "lp-b ghost", "♡ Wishlist"); w.href = next; w.title = "Sign in to add this card to your wishlist";
      var b = el("a", "lp-b ghost", "◇ Looking to buy"); b.href = next; b.title = "Sign in to be put in touch with collectors who own this card";
      var c = el("a", "lp-b ghost", "＋ Collection"); c.href = next; c.title = "Sign in to add this card to your collection";
      slot.appendChild(w); slot.appendChild(b); slot.appendChild(c);
    }

    function fill(slot, cardId) {
      if (!cardId || slot.getAttribute("data-done") === cardId) return;
      slot.setAttribute("data-done", cardId);
      if (!signedIn) return signedOutButtons(slot);
      api("/api/card-status?card=" + encodeURIComponent(cardId)).then(function (s) { draw(slot, cardId, s); })
        .catch(function (e) { if (e.status === 401) { signedIn = false; } signedOutButtons(slot); });
    }

    function draw(slot, cardId, s) {
      slot.textContent = "";
      var note = el("span", "lp-note");
      function fail(e) { note.textContent = e.message; }
      function reload() { return api("/api/card-status?card=" + encodeURIComponent(cardId)).then(function (n) { draw(slot, cardId, n); }); }

      var wish = el("button", "lp-b" + (s.wished ? " on" : ""), s.wished ? "♥ On your wishlist" : "♡ Add to wishlist");
      wish.type = "button";
      wish.title = s.wished ? "Remove from your wishlist" : "Add to your wishlist";
      wish.addEventListener("click", function () {
        wish.disabled = true;
        api("/api/wishlist/" + encodeURIComponent(cardId), s.wished ? "DELETE" : "PUT").then(reload).catch(function (e) { wish.disabled = false; fail(e); });
      });
      slot.appendChild(wish);

      // Looking to buy: the list that sends chat requests to collectors who own the card.
      var buy = el("button", "lp-b" + (s.buying ? " on" : ""), s.buying ? "◆ Looking to buy" : "◇ Looking to buy");
      buy.type = "button";
      buy.title = s.buying ? "Remove from your Looking to buy list" : "Add to your Looking to buy list: collectors who own this card are sent a chat request";
      buy.addEventListener("click", function () {
        buy.disabled = true;
        api("/api/buying/" + encodeURIComponent(cardId), s.buying ? "DELETE" : "PUT").then(reload).catch(function (e) { buy.disabled = false; fail(e); });
      });
      slot.appendChild(buy);

      var add = el("button", "lp-b" + (s.owned.length ? " on" : ""), s.owned.length ? "✓ In your collection" : "＋ Add to collection");
      add.type = "button";
      add.addEventListener("click", function () {
        add.hidden = true;
        var sel = gradeSelect();
        var ok = el("button", "lp-b", "Add"); ok.type = "button";
        var cancel = el("button", "lp-b ghost", "Cancel"); cancel.type = "button";
        cancel.addEventListener("click", function () { draw(slot, cardId, s); });
        ok.addEventListener("click", function () {
          var i = sel.value.indexOf(":");
          ok.disabled = true;
          api("/api/collection", "POST", { cardId: cardId, grader: sel.value.slice(0, i), grade: sel.value.slice(i + 1) })
            .then(reload).catch(function (e) { ok.disabled = false; fail(e); });
        });
        slot.insertBefore(cancel, note); slot.insertBefore(ok, cancel); slot.insertBefore(sel, ok);
      });
      slot.appendChild(add);

      // Your own folders on the account's Sets tab: put this card on one of those checklists.
      var fold = el("button", "lp-b ghost", "\uff0b Folder");
      fold.type = "button";
      fold.title = "Add this card to one of your folders";
      fold.addEventListener("click", function () {
        fold.disabled = true;
        api("/api/folders").then(function (d) {
          var mine = (d.items || []).filter(function (f) { return f.kind === "custom"; });
          fold.hidden = true;
          if (!mine.length) {
            note.textContent = "You have no folders yet. ";
            var mk = el("a", null, "Make one on the Sets tab"); mk.href = "/account/#sets";
            note.appendChild(mk); note.appendChild(document.createTextNode("."));
            return;
          }
          var sel = el("select");
          sel.setAttribute("aria-label", "Folder");
          mine.forEach(function (f) {
            var o = el("option", null, f.name + (f.cardIds.indexOf(cardId) >= 0 ? " (already in)" : ""));
            o.value = String(f.id); sel.appendChild(o);
          });
          var ok = el("button", "lp-b", "Add to folder"); ok.type = "button";
          var cancel = el("button", "lp-b ghost", "Cancel"); cancel.type = "button";
          cancel.addEventListener("click", function () { draw(slot, cardId, s); });
          ok.addEventListener("click", function () {
            ok.disabled = true;
            api("/api/folders/" + sel.value + "/cards", "POST", { cardIds: [cardId] }).then(function () {
              draw(slot, cardId, s);
              var n = slot.querySelector(".lp-note");
              if (n && !n.textContent) { n.textContent = "Added to the folder. "; var a = el("a", null, "Open Sets"); a.href = "/account/#sets"; n.appendChild(a); n.appendChild(document.createTextNode(".")); }
            }).catch(function (e) { ok.disabled = false; fail(e); });
          });
          slot.insertBefore(cancel, note); slot.insertBefore(ok, cancel); slot.insertBefore(sel, ok);
        }).catch(function (e) { fold.disabled = false; fail(e); });
      });
      slot.appendChild(fold);
      slot.appendChild(note);
      if (s.owned.length) {
        note.appendChild(document.createTextNode("You own: " + s.owned.map(gradeLabel).join(", ") + ". Tap the button to add another copy, or "));
        var manage = el("a", null, "manage your collection"); manage.href = "/account/#collection";
        note.appendChild(manage);
        note.appendChild(document.createTextNode("."));
      }
    }

    // ---- "Track this set": follow a set on the account's Sets tab ----------------
    var trackButtons = document.querySelectorAll("[data-track-set]");
    if (trackButtons.length) {
      var tracked = {};   // set address -> folder id
      var paint = function (b) {
        var on = !!tracked[b.getAttribute("data-track-set")], short = b.hasAttribute("data-track-short");
        b.setAttribute("aria-pressed", String(on));
        b.textContent = on ? (short ? "\u2713 Tracking" : "\u2713 Tracking this set") : (short ? "\uff0b Track" : "\uff0b Track this set");
        b.title = on ? "On your Sets tab. Press to stop tracking." : "Follow this set on your account's Sets tab and see how much of it you own";
        if (b.classList.contains("lp-b")) { b.classList.toggle("on", on); b.classList.toggle("ghost", !on); }
      };
      Array.prototype.forEach.call(trackButtons, function (b) {
        paint(b);
        b.addEventListener("click", function () {
          var ref = b.getAttribute("data-track-set");
          if (!signedIn) { location.href = "/account/?next=" + encodeURIComponent(location.pathname); return; }
          b.disabled = true;
          var done = function () { b.disabled = false; Array.prototype.forEach.call(trackButtons, paint); };
          if (tracked[ref]) api("/api/folders/" + tracked[ref], "DELETE").then(function () { delete tracked[ref]; }).then(done, done);
          else api("/api/folders", "POST", { kind: "set", ref: ref }).then(function (r) { tracked[ref] = r.id; }).then(done, done);
        });
      });
      if (signedIn) api("/api/folders").then(function (d) {
        (d.items || []).forEach(function (f) { if (f.kind === "set") tracked[f.ref] = f.id; });
        Array.prototype.forEach.call(trackButtons, paint);
      }).catch(function () {});
    }

    // Static card pages carry an empty slot with the card id.
    Array.prototype.forEach.call(document.querySelectorAll(".lp-actions[data-card]"), function (slot) {
      fill(slot, slot.getAttribute("data-card"));
    });

    // The app draws a card into #ledger; add the slot each time it does.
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
          if (!detail || detail.querySelector(".lp-actions")) return;
          var id = currentCard(detail);
          if (!id) return;
          var slot = el("div", "lp-actions");
          var hero = detail.querySelector(".hero");
          if (hero && hero.parentNode === detail) detail.insertBefore(slot, hero); else detail.appendChild(slot);
          fill(slot, id);
        } catch (e) {}
      };
      new MutationObserver(check).observe(ledger, { childList: true });
      check();
    }

    // ---- "something is waiting" count on the Account link ----------------------
    if (signedIn) {
      var links = document.querySelectorAll("a.lp-acct");
      if (links.length) {
        var show = function (n) {
          if (!n) return;
          Array.prototype.forEach.call(links, function (a) { a.appendChild(el("span", "lp-count", String(n))); });
        };
        var cached = null;
        try { cached = JSON.parse(sessionStorage.getItem("lp-count") || "null"); } catch (e) {}
        if (cached && Date.now() - cached.t < 60000) show(cached.n);
        else api("/api/me").then(function (d) {
          var c = d.counts || {}, n = (c.requests || 0) + (c.unread || 0) + (c.friendRequests || 0) + (c.alerts || 0);
          try { sessionStorage.setItem("lp-count", JSON.stringify({ t: Date.now(), n: n })); } catch (e) {}
          show(n);
        }).catch(function () {});
      }
    }
  } catch (e) { /* never let the account extras break a page */ }
})();
