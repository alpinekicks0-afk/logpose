/* Log Pose account section (/account/).
   Everything a person types or another person wrote is put on the page with
   textContent, never as HTML. */
(function () {
  "use strict";
  var root = document.getElementById("lp-account");
  if (!root) return;

  var S = { config: null, me: null, counts: {}, signupPending: false, index: null, timer: null };
  var qs = new URLSearchParams(location.search);

  // ---- tiny helpers --------------------------------------------------------
  function h(tag, props) {
    var el = document.createElement(tag), i, k;
    props = props || {};
    for (k in props) {
      if (k === "class") el.className = props[k];
      else if (k === "text") el.textContent = props[k];
      else if (k.slice(0, 2) === "on") el.addEventListener(k.slice(2), props[k]);
      else if (props[k] === true) el.setAttribute(k, "");
      else if (props[k] !== false && props[k] != null) el.setAttribute(k, props[k]);
    }
    for (i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c == null || c === false) continue;
      if (Array.isArray(c)) c.forEach(function (x) { if (x != null && x !== false) el.appendChild(typeof x === "string" ? document.createTextNode(x) : x); });
      else el.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
    }
    return el;
  }
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }
  function api(path, opts) {
    opts = opts || {};
    var init = { method: opts.method || "GET", credentials: "same-origin", headers: { "X-Requested-With": "logpose" } };
    if (opts.body !== undefined) { init.headers["Content-Type"] = "application/json"; init.body = JSON.stringify(opts.body); }
    return fetch(path, init).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) { var e = new Error(data.message || "Something went wrong."); e.code = data.error; e.status = res.status; throw e; }
        return data;
      });
    });
  }
  function when(ts) {
    var d = new Date(ts * 1000), n = new Date();
    var sameDay = d.toDateString() === n.toDateString();
    return sameDay ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
      : d.toLocaleDateString([], { month: "short", day: "numeric" }) + ", " + d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }
  function gradeLabel(grader, grade) {
    if (grader === "raw") return "Raw (ungraded)";
    if (grader === "psa") return "PSA " + grade;
    return grade === "BL" ? "BGS 10 Black Label" : "BGS " + grade;
  }
  function gradeSelect(current) {
    var sel = h("select", { "aria-label": "Grade" }), g;
    function opt(v, label) { var o = h("option", { value: v, text: label }); if (v === current) o.selected = true; sel.appendChild(o); }
    opt("raw:", "Raw (ungraded)");
    for (g = 10; g >= 1; g--) opt("psa:" + g, "PSA " + g);
    opt("bgs:BL", "BGS 10 Black Label");
    for (g = 10; g >= 1; g -= 0.5) opt("bgs:" + g, "BGS " + g);
    return sel;
  }
  function money(cents) {
    var whole = Math.floor(cents / 100), rest = cents % 100;
    return "$" + String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (rest ? "." + (rest < 10 ? "0" : "") + rest : "");
  }
  // The "For sale" mark that sits on the picture of a listed card.
  function forSale(listing) {
    return listing ? h("span", { class: "lpa-forsale", text: "For sale · " + money(listing.price) }) : null;
  }
  // ---- stacking: duplicate copies of one card shown as a single tile ---------
  // Groups items that are the same card, keeping the order of each card's first copy.
  function stacksOf(items) {
    var seen = {}, out = [];
    items.forEach(function (it) {
      if (!seen[it.cardId]) { seen[it.cardId] = []; out.push(seen[it.cardId]); }
      seen[it.cardId].push(it);
    });
    return out;
  }
  // "PSA 10 ×2 · Raw": the grades in a stack, best first as they are ordered in the list.
  function gradeSummary(copies) {
    var n = {}, order = [];
    copies.forEach(function (it) {
      var g = it.grader === "raw" ? "Raw" : gradeLabel(it.grader, it.grade);
      if (!n[g]) { n[g] = 0; order.push(g); }
      n[g]++;
    });
    return order.map(function (g) { return g + (n[g] > 1 ? " ×" + n[g] : ""); }).join(" · ");
  }
  function stackSale(copies) {
    var listed = copies.filter(function (it) { return it.listing; });
    if (!listed.length) return null;
    return listed.length === 1 ? forSale(listed[0].listing) : h("span", { class: "lpa-forsale", text: listed.length + " for sale" });
  }
  // The switch, with an (i) that explains it on hover, on focus and on tap.
  function stackSwitch(on, onChange) {
    var sw = h("button", { type: "button", class: "lpa-switch", role: "switch", "aria-checked": on ? "true" : "false", id: "lpa-stacking", "aria-label": "Stacking" },
      h("span", { class: "knob" }));
    sw.addEventListener("click", function () {
      var next = sw.getAttribute("aria-checked") !== "true";
      sw.setAttribute("aria-checked", next ? "true" : "false");
      onChange(next);
    });
    var tip = h("span", { class: "lpa-tip", role: "tooltip", id: "lpa-stacking-tip",
      text: "Stacking groups duplicate copies of the same card into one tile with a count, like ×3. Open a stack to grade, remove or list a single copy. Switched off, every copy shows as its own card. This also applies to your profile." });
    var info = h("button", { type: "button", class: "lpa-info", "aria-label": "What is stacking?", "aria-describedby": "lpa-stacking-tip" }, "i", tip);
    info.addEventListener("click", function (ev) { ev.stopPropagation(); info.classList.toggle("open"); });
    info.addEventListener("blur", function () { info.classList.remove("open"); });
    return h("span", { class: "lpa-stackctl" }, h("label", { for: "lpa-stacking", text: "Stacking" }), sw, info);
  }

  function splitGrade(v) { var i = v.indexOf(":"); return { grader: v.slice(0, i), grade: v.slice(i + 1) }; }
  function card(id) { return (S.index && S.index[id]) || { n: "Unknown card", no: id, p: "", i: "", s: "" }; }
  function cardImg(c) {
    return c.i ? h("img", { src: "/" + c.i, alt: c.n + " " + c.no, loading: "lazy" }) : h("div", { class: "noimg", text: "No image" });
  }
  function cardLink(c, cls) {
    return c.s ? h("a", { class: cls || "t", href: "/card/" + c.s + "/", text: c.n }) : h("span", { class: cls || "t", text: c.n });
  }
  // A card's artist credit: usually one name, now and then two joined by " / ".
  function artistList(a) { return a ? String(a).split(" / ").map(function (x) { return x.trim(); }).filter(Boolean) : []; }
  var ARTIST_NAMES = null;
  function allArtists() {
    if (ARTIST_NAMES) return ARTIST_NAMES;
    var seen = {};
    Object.keys(S.index || {}).forEach(function (id) { artistList(S.index[id].a).forEach(function (a) { seen[a] = true; }); });
    ARTIST_NAMES = Object.keys(seen).sort(function (x, y) { return x.toLowerCase() < y.toLowerCase() ? -1 : x.toLowerCase() > y.toLowerCase() ? 1 : 0; });
    return ARTIST_NAMES;
  }
  function tile(id, extra) {
    var c = card(id);
    return h("div", { class: "lpa-card", "data-card": id }, cardImg(c), cardLink(c), h("div", { class: "m", text: c.no + (c.p ? " · " + c.p : "") }), extra);
  }
  function mini(id, lines) {
    var c = card(id);
    return h("div", { class: "lpa-mini" }, cardImg(c), h("div", { class: "tx" }, h("b", null, cardLink(c, "t")),
      h("span", { class: "muted", text: c.no + (c.p ? " · " + c.p : "") }), lines));
  }
  function flash(el, msg, cls) {
    var n = h("div", { class: cls || "error", role: "alert", text: msg });
    el.insertBefore(n, el.firstChild);
    setTimeout(function () { if (n.parentNode) n.parentNode.removeChild(n); }, 6000);
  }
  function busy(btn, promise) {
    btn.disabled = true;
    return promise.then(function (v) { btn.disabled = false; return v; }, function (e) { btn.disabled = false; throw e; });
  }
  function profileHref(name) { return "/account/?u=" + encodeURIComponent(name); }
  // The emblem given to everyone who joined before launch. It is permanent.
  function betaBadge(u) {
    if (!u || !u.betaTester) return null;
    var b = h("span", { class: "lpa-beta", title: "Beta Tester: joined Log Pose before launch" });
    var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 16 16"); svg.setAttribute("aria-hidden", "true");
    var star = document.createElementNS("http://www.w3.org/2000/svg", "path");
    // an eight-point compass rose
    star.setAttribute("d", "M8 0l1.6 5.2L13.7 2.3 10.8 6.4 16 8l-5.2 1.6 2.9 4.1-4.1-2.9L8 16l-1.6-5.2-4.1 2.9 2.9-4.1L0 8l5.2-1.6L2.3 2.3l4.1 2.9z");
    svg.appendChild(star); b.appendChild(svg);
    b.appendChild(document.createTextNode("Beta Tester"));
    return b;
  }
  // "Signed in as …" line at the top of the account section.
  function whoLine(p) {
    clear(p);
    p.appendChild(document.createTextNode("Signed in as "));
    p.appendChild(h("b", { text: S.me.username }));
    p.appendChild(document.createTextNode(" · " + (S.me.isPublic ? "public profile" : "private profile") + " "));
    var badge = betaBadge(S.me); if (badge) p.appendChild(badge);
    return p;
  }
  // Shown wherever members can start or carry on a deal.
  function tradeNotice() {
    return h("div", { class: "lpa-risk", role: "note" },
      h("b", { text: "Trade at your own risk. " }),
      "Always do a thorough reference check before sending any money or cards. Log Pose is not a party to, and is not financially responsible for, any transaction that happens through the platform. ",
      h("a", { href: "/terms/", text: "Terms" }), ".");
  }
  function stopTimer() { if (S.timer) { clearInterval(S.timer); S.timer = null; } }

  // ---- start ---------------------------------------------------------------
  function start() {
    Promise.all([
      api("/api/config").catch(function () { return { ready: false, providers: {} }; }),
      fetch("/assets/cards-index.json").then(function (r) { return r.json(); }).catch(function () { return {}; }),
    ]).then(function (r) {
      S.config = r[0]; S.index = r[1];
      if (!S.config.ready) return renderOff();
      return refreshMe().then(route);
    }).catch(function () { renderOff(); });
    window.addEventListener("hashchange", route);
  }
  function refreshMe() {
    return api("/api/me").then(function (d) {
      S.me = d.user; S.counts = d.counts || {}; S.signupPending = !!d.signupPending;
    });
  }
  function renderOff() {
    clear(root).appendChild(h("div", null, h("h1", { text: "Accounts" }),
      h("p", { class: "note", text: "Accounts are not switched on yet. The rest of Log Pose works as usual." })));
  }

  function route() {
    stopTimer();
    if (!S.me) return S.signupPending ? renderSignup() : renderSignedOut();
    var viewing = qs.get("u");
    if (viewing && !location.hash) return renderProfile(viewing);
    var hash = (location.hash || "#wishlist").slice(1);
    var chat = /^chat\/(\d+)$/.exec(hash);
    var listing = /^list\/(\d+)$/.exec(hash);
    var frame = shell(chat ? "chats" : listing || hash === "listings" ? "collection" : hash);
    if (chat) return viewChat(frame, Number(chat[1]));
    if (listing) return viewListing(frame, Number(listing[1]));
    var views = { wishlist: viewWishlist, buying: viewBuying, collection: viewCollection, sets: viewSets, listings: viewMyListings, alerts: viewAlerts,
      requests: viewRequests, chats: viewChats, friends: viewFriends, profile: viewSettings, reports: viewReports };
    (views[hash] || viewWishlist)(frame);
    refreshCounts();   // moving between tabs does not reload the page, so re-check what is waiting
  }

  function shell(active) {
    var tabs = [["wishlist", "Wishlist"], ["buying", "Looking to buy"], ["collection", "Collection"], ["sets", "Sets"], ["alerts", "Alerts", S.counts.alerts],
      ["requests", "Chat requests", S.counts.requests],
      ["chats", "Chats", S.counts.unread], ["friends", "Friends", S.counts.friendRequests], ["profile", "Profile"]];
    if (S.me.isAdmin) tabs.push(["reports", "Reports"]);
    var nav = h("nav", { class: "lpa-tabs", "aria-label": "Account sections" }, tabs.map(function (t) {
      return h("a", { href: "/account/#" + t[0], class: t[0] === active ? "on" : "", "data-tab": t[0] }, t[1],
        t[2] ? h("span", { class: "lpa-badge", text: String(t[2]) }) : null);
    }));
    nav.appendChild(h("a", { href: "/marketplace/", class: "lpa-out", text: "Marketplace →" }));
    nav.appendChild(h("a", { href: "/collections/", class: "lpa-out", text: "Collections →" }));
    var frame = h("div", { class: "lpa-view" });
    clear(root).appendChild(h("div", null,
      h("h1", { text: "Your account" }),
      whoLine(h("p", { class: "muted" })),
      nav, frame));
    // On a phone the tabs are one scrolling row: bring the open tab into view.
    var on = nav.querySelector("a.on");
    if (on && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = on.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2 - nav.offsetLeft;
    return frame;
  }

  // ---- signed out / sign up ------------------------------------------------
  function renderSignedOut() {
    // Came from a card's Wishlist / Collection button: go back to that page after signing in.
    var from = qs.get("next") || "";
    var next = /^\/(?!\/)[A-Za-z0-9\-._~\/]*$/.test(from) && from.length < 200 ? from : "/account/" + location.hash;
    var p = S.config.providers || {};
    var box = h("div", null, h("h1", { text: "Your account" }),
      h("p", null, "Sign in to keep a wishlist and a collection, and to be connected with collectors who own the cards you are looking to buy."));
    if (qs.get("signin") === "failed") box.appendChild(h("div", { class: "error", text: "That sign-in did not go through. Please try again." }));
    if (!p.google && !p.discord) {
      box.appendChild(h("p", { class: "note", text: "Sign-in is not switched on yet." }));
    } else {
      var row = h("div", { class: "lpa-row" });
      if (p.google) row.appendChild(h("a", { class: "lpa-btn", href: "/api/auth/google/start?next=" + encodeURIComponent(next), text: "Continue with Google" }));
      if (p.discord) row.appendChild(h("a", { class: "lpa-btn", href: "/api/auth/discord/start?next=" + encodeURIComponent(next), text: "Continue with Discord" }));
      box.appendChild(row);
      box.appendChild(h("p", { class: "muted" }, "Log Pose keeps only an anonymous ID from Google or Discord. It never sees your password and does not ask for your email. Accounts are for people aged 18 or over. See the ",
        h("a", { href: "/privacy/", text: "privacy page" }), "."));
    }
    clear(root).appendChild(box);
  }

  function renderSignup() {
    var captchaToken = S.config.turnstileSiteKey === "test-mode" ? "ok" : "";
    var name = h("input", { type: "text", id: "lpa-username", maxlength: "20", autocomplete: "off", autocapitalize: "off", spellcheck: "false" });
    var pub = h("input", { type: "radio", name: "vis", value: "public", id: "lpa-vis-public" });
    var priv = h("input", { type: "radio", name: "vis", value: "private", id: "lpa-vis-private", checked: true });
    var adult = h("input", { type: "checkbox", id: "lpa-adult" });
    var terms = h("input", { type: "checkbox", id: "lpa-terms" });
    var captcha = h("div", { id: "lpa-captcha" });
    var submit = h("button", { class: "lpa-btn", type: "submit", text: "Create account" });
    var form = h("form", { class: "lpa-form", novalidate: true },
      h("label", { for: "lpa-username", text: "Choose a username" }), name,
      h("p", { class: "hint", text: "3–20 letters, numbers or underscores. This is the name other collectors see." }),
      h("label", { text: "Who can see your account?" }),
      h("label", { class: "check", for: "lpa-vis-private" }, priv, h("span", null, h("b", { text: "Private. " }), "Only friends you accept can see your lists, and you only get chat requests with friends. You cannot be found in search and never appear in Collections. If you list a card for sale, that listing is public and shows your username.")),
      h("label", { class: "check", for: "lpa-vis-public" }, pub, h("span", null, h("b", { text: "Public. " }), "Anyone signed in can find you and see your lists, bio and links, and your profile can appear in Collections. You get chat requests with any public collector who owns a card you are looking to buy, or is looking to buy a card you own. Cards you list for sale can be seen by everyone.")),
      h("label", { class: "check", for: "lpa-adult" }, adult, h("span", { text: "I am 18 or older." })),
      h("label", { class: "check", for: "lpa-terms" }, terms, h("span", null, "I agree to the ", h("a", { href: "/terms/", target: "_blank", rel: "noopener", text: "terms" }), " and have read the ", h("a", { href: "/privacy/", target: "_blank", rel: "noopener", text: "privacy page" }), ". I understand that any trade is at my own risk and that Log Pose is not financially responsible for transactions between members.")),
      h("label", { text: "Confirm you are a real person" }), captcha,
      h("div", { class: "lpa-row", style: "margin-top:16px" }, submit));
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      if (!captchaToken) return flash(form, "Please complete the captcha first.");
      busy(submit, api("/api/signup", { method: "POST", body: {
        username: name.value.trim(), isPublic: pub.checked, adult: adult.checked, terms: terms.checked, captcha: captchaToken } }))
        .then(function () { history.replaceState(null, "", "/account/"); qs = new URLSearchParams(""); return refreshMe(); })
        .then(route)
        .catch(function (e) {
          flash(form, e.message);
          if (e.code === "captcha" && window.turnstile) { try { window.turnstile.reset(); } catch (x) {} captchaToken = ""; }
          if (e.code === "signup_expired") { S.signupPending = false; }
        });
    });
    clear(root).appendChild(h("div", null, h("h1", { text: "Finish creating your account" }),
      h("p", { class: "muted", text: "One more step. Nothing is saved until you press Create account." }), form));

    if (S.config.turnstileSiteKey === "test-mode") {
      captcha.appendChild(h("p", { class: "muted", text: "Captcha (test mode)." }));
    } else if (!S.config.turnstileSiteKey) {
      captcha.appendChild(h("p", { class: "error", text: "The captcha is not switched on yet, so new accounts cannot be created." }));
      submit.disabled = true;
    } else {
      window.lpTurnstileReady = function () {
        window.turnstile.render(captcha, { sitekey: S.config.turnstileSiteKey,
          callback: function (t) { captchaToken = t; }, "expired-callback": function () { captchaToken = ""; } });
      };
      var sc = document.createElement("script");
      sc.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=lpTurnstileReady";
      sc.async = true;
      document.head.appendChild(sc);
    }
  }

  // ---- add-a-card search ---------------------------------------------------
  function cardSearch(placeholder, renderAction) {
    var input = h("input", { class: "lpa-input", type: "text", placeholder: placeholder, "aria-label": placeholder, autocomplete: "off" });
    var results = h("div", { class: "lpa-results", hidden: true });
    input.addEventListener("input", function () {
      var term = input.value.trim().toLowerCase();
      clear(results);
      if (term.length < 2) { results.hidden = true; return; }
      var found = [], id;
      for (id in S.index) {
        var c = S.index[id];
        if ((c.n + " " + c.no + " " + c.p).toLowerCase().indexOf(term) >= 0) { found.push(id); if (found.length >= 30) break; }
      }
      results.hidden = false;
      if (!found.length) { results.appendChild(h("div", { class: "r muted", text: "No card matches that." })); return; }
      found.forEach(function (cid) { results.appendChild(h("div", { class: "r", "data-card": cid }, mini(cid), renderAction(cid))); });
    });
    return h("div", { class: "lpa-search" }, input, results);
  }

  // ---- wishlist + collection: island filters and edit-order mode ---------------
  var ISLANDS = [];
  try { ISLANDS = JSON.parse(root.getAttribute("data-islands") || "[]"); } catch (e) {}

  function gripIcon() {
    var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 16 16"); svg.setAttribute("aria-hidden", "true");
    [[5, 3], [11, 3], [5, 8], [11, 8], [5, 13], [11, 13]].forEach(function (p) {
      var c = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      c.setAttribute("cx", p[0]); c.setAttribute("cy", p[1]); c.setAttribute("r", 1.6); svg.appendChild(c);
    });
    return svg;
  }

  // One list of cards with filter chips and an "Edit order" mode.
  // opts: frame, emptyText, keyOf(item), fetch() -> Promise<items>, saveOrder(keys) -> Promise,
  //       controls(item, reload) -> what a tile shows normally, label(item) -> short text in edit mode,
  //       onEditing(bool) -> called when edit mode starts or ends.
  //       stack (optional): { on, save(bool) -> Promise } adds the Stacking switch; with it on,
  //       copies of the same card are drawn as one tile that opens to show each copy.
  //       artists (optional): true adds the "Illustrator" dropdown, listing every credited illustrator.
  function cardList(opts) {
    var st = { items: [], filter: "", artist: "", editing: false, dirty: false, stacking: !!(opts.stack && opts.stack.on), open: {} };
    var chips = h("div", { class: "lpa-chips", role: "group", "aria-label": "Filter by series" });
    var artistSel = h("select", { id: "lpa-artist", "aria-label": "Filter by illustrator" });
    var artistRow = h("label", { class: "lpa-artist", hidden: true }, h("span", { text: "Illustrator" }), artistSel);
    artistSel.addEventListener("change", function () { st.artist = artistSel.value; drawGrid(); });
    var bar = h("div", { class: "lpa-editbar" });
    var hint = h("p", { class: "muted", hidden: true, text: "Drag a card by its handle, or use the arrows, to change the order. Press Done to save." });
    var empty = h("p", { class: "muted" });
    var grid = h("div", { class: "lpa-grid" });
    var drag = null;

    function islandsOf(it) { return card(it.cardId).t || []; }
    function artistsOf(it) { return artistList(card(it.cardId).a); }
    function visible() {
      var out = st.filter ? st.items.filter(function (it) { return islandsOf(it).indexOf(st.filter) >= 0; }) : st.items;
      return st.artist ? out.filter(function (it) { return artistsOf(it).indexOf(st.artist) >= 0; }) : out;
    }

    // Every artist credited on Log Pose, the ones in this list first with how many cards each has here.
    function drawArtists() {
      if (!opts.artists) return;
      var all = allArtists(), mine = {};
      st.items.forEach(function (it) { artistsOf(it).forEach(function (a) { mine[a] = (mine[a] || 0) + 1; }); });
      artistRow.hidden = !all.length || !st.items.length;
      if (st.artist && all.indexOf(st.artist) < 0) st.artist = "";
      clear(artistSel);
      artistSel.appendChild(h("option", { value: "", text: "All illustrators" }));
      function group(label, names, count) {
        if (!names.length) return;
        var g = h("optgroup", { label: label });
        names.forEach(function (a) { g.appendChild(h("option", { value: a, text: count ? a + " (" + mine[a] + ")" : a })); });
        artistSel.appendChild(g);
      }
      group("In this list", all.filter(function (a) { return mine[a]; }), true);
      group("Every other illustrator", all.filter(function (a) { return !mine[a]; }), false);
      artistSel.value = st.artist;
    }

    function drawChips() {
      clear(chips);
      var counts = {};
      st.items.forEach(function (it) { islandsOf(it).forEach(function (k) { counts[k] = (counts[k] || 0) + 1; }); });
      if (st.filter && !counts[st.filter]) st.filter = "";
      var present = ISLANDS.filter(function (i) { return counts[i[0]]; });
      chips.hidden = !present.length;
      function chip(key, label, n) {
        var on = st.filter === key;
        var b = h("button", { type: "button", class: "lpa-chip" + (on ? " on" : ""), "aria-pressed": on ? "true" : "false", "data-island": key || "all" },
          label, h("span", { class: "n", text: String(n) }));
        b.addEventListener("click", function () { st.filter = key; draw(); });
        return b;
      }
      chips.appendChild(chip("", "All", st.items.length));
      present.forEach(function (i) { chips.appendChild(chip(i[0], i[1], counts[i[0]])); });
    }

    function drawBar() {
      clear(bar);
      if (st.editing) {
        var done = h("button", { class: "lpa-btn small", type: "button", text: "Done" });
        var cancel = h("button", { class: "lpa-btn ghost small", type: "button", text: "Cancel" });
        done.addEventListener("click", function () {
          if (!st.dirty) { st.editing = false; draw(); return; }
          busy(done, opts.saveOrder(st.items.map(opts.keyOf)))
            .then(function () { st.editing = false; st.dirty = false; return load(); })
            .catch(function (e) { flash(opts.frame, e.message); });
        });
        cancel.addEventListener("click", function () { st.editing = false; st.dirty = false; load().catch(function () {}); });
        bar.appendChild(done); bar.appendChild(cancel);
      } else {
        if (opts.stack && st.items.length) {
          bar.appendChild(stackSwitch(st.stacking, function (on) {
            st.stacking = on; st.open = {};
            drawGrid();
            opts.stack.save(on).catch(function (e) { flash(opts.frame, e.message); });
          }));
        }
        if (st.items.length > 1) {
          var edit = h("button", { class: "lpa-btn ghost small", type: "button", text: "Edit order" });
          edit.addEventListener("click", function () { st.editing = true; draw(); });
          bar.appendChild(edit);
        }
      }
      hint.textContent = "Drag a card by its handle, or use the arrows, to change the order. Press Done to save." +
        (st.stacking ? " Stacks are shown as separate copies while you edit." : "");
      hint.hidden = !st.editing;
      if (opts.onEditing) opts.onEditing(st.editing);
    }

    // Put the cards on screen in a new order without disturbing the ones a filter is hiding.
    function applyVisibleOrder(newVisible) {
      var slot = {}, k = 0;
      visible().forEach(function (it) { slot[String(opts.keyOf(it))] = true; });
      st.items = st.items.map(function (it) { return slot[String(opts.keyOf(it))] ? newVisible[k++] : it; });
      st.dirty = true;
    }
    function step(it, delta) {
      var vis = visible().slice(), i = vis.indexOf(it), j = i + delta;
      if (i < 0 || j < 0 || j >= vis.length) return;
      vis.splice(i, 1); vis.splice(j, 0, it);
      applyVisibleOrder(vis); drawGrid();
      var again = grid.querySelector('[data-key="' + String(opts.keyOf(it)) + '"] .' + (delta < 0 ? "lpa-prev" : "lpa-next"));
      if (again && again.disabled) again = again.parentNode.querySelector("button:not([disabled])");
      if (again) again.focus();
    }

    // Dragging: the card being moved stays in the grid and trades places with whichever card the
    // pointer is over, so what you see while dragging is the order you will get.
    function place() {
      var under = document.elementFromPoint(drag.x, drag.y);
      var over = under && under.closest ? under.closest(".lpa-card") : null;
      if (!over || over === drag.el || over.parentNode !== grid) return;
      var tiles = Array.prototype.slice.call(grid.children);
      grid.insertBefore(drag.el, tiles.indexOf(drag.el) < tiles.indexOf(over) ? over.nextSibling : over);
      drag.moved = true;
    }
    function onMove(ev) { if (drag) { drag.x = ev.clientX; drag.y = ev.clientY; place(); } }
    function tick() {                       // scroll the page when the pointer nears the top or bottom edge
      if (!drag) return;
      var edge = 70, dy = drag.y < edge ? -14 : drag.y > window.innerHeight - edge ? 14 : 0;
      if (dy) { window.scrollBy(0, dy); place(); }
    }
    function endDrag() {
      if (!drag) return;
      clearInterval(drag.timer);
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerup", endDrag);
      document.removeEventListener("pointercancel", endDrag);
      document.body.classList.remove("lpa-dragging");
      if (drag.moved) {
        var byKey = {};
        visible().forEach(function (it) { byKey[String(opts.keyOf(it))] = it; });
        applyVisibleOrder(Array.prototype.map.call(grid.children, function (el) { return byKey[el.getAttribute("data-key")]; }));
      }
      drag = null;
      drawGrid();
    }
    function startDrag(ev, el) {
      if (drag || (ev.button != null && ev.button > 0)) return;
      ev.preventDefault();
      drag = { el: el, x: ev.clientX, y: ev.clientY, moved: false, timer: setInterval(tick, 30) };
      el.classList.add("drag");
      document.body.classList.add("lpa-dragging");
      document.addEventListener("pointermove", onMove);
      document.addEventListener("pointerup", endDrag);
      document.addEventListener("pointercancel", endDrag);
    }

    function drawGrid() {
      clear(grid);
      var vis = visible();
      empty.textContent = !st.items.length ? opts.emptyText
        : (!vis.length && st.artist) ? "No cards by " + st.artist + " here yet." : "";
      if (st.stacking && !st.editing) {
        stacksOf(vis).forEach(function (copies) {
          var cid = copies[0].cardId;
          function toggle(open) { st.open[cid] = open; drawGrid(); }
          if (copies.length === 1) {
            grid.appendChild(tile(cid, opts.controls(copies[0], load)));
          } else if (!st.open[cid]) {
            // One tile for the whole stack.
            var show = h("button", { class: "lpa-btn ghost small", type: "button", text: "Show " + copies.length + " copies" });
            show.addEventListener("click", function () { toggle(true); });
            var el = tile(cid, [h("span", { class: "lpa-count", title: copies.length + " copies", text: "×" + copies.length }), stackSale(copies),
              h("div", { class: "g", text: gradeSummary(copies) }), show]);
            el.classList.add("stack");
            el.setAttribute("data-stack", String(copies.length));
            grid.appendChild(el);
          } else {
            // The stack opened out: each copy with its own controls, and a mark that closes it again.
            copies.forEach(function (it, i) {
              var close = h("button", { class: "lpa-count open", type: "button", title: "Stack these copies again", text: (i + 1) + " of " + copies.length + " ▴" });
              close.addEventListener("click", function () { toggle(false); });
              var one = tile(cid, [close].concat(opts.controls(it, load)));
              one.classList.add("unstacked");
              one.setAttribute("data-key", String(opts.keyOf(it)));
              grid.appendChild(one);
            });
          }
        });
        return;
      }
      vis.forEach(function (it, i) {
        var el;
        if (!st.editing) {
          el = tile(it.cardId, opts.controls(it, load));
        } else {
          var prev = h("button", { class: "lpa-btn ghost small lpa-prev", type: "button", "aria-label": "Move earlier", title: "Move earlier", text: "◀" });
          var next = h("button", { class: "lpa-btn ghost small lpa-next", type: "button", "aria-label": "Move later", title: "Move later", text: "▶" });
          var grip = h("span", { class: "lpa-handle", title: "Drag to move" }, gripIcon(), "Drag");
          prev.disabled = i === 0; next.disabled = i === vis.length - 1;
          prev.addEventListener("click", function () { step(it, -1); });
          next.addEventListener("click", function () { step(it, 1); });
          el = tile(it.cardId, [opts.label ? h("div", { class: "g", text: opts.label(it) }) : null, h("div", { class: "lpa-move" }, prev, grip, next)]);
          el.classList.add("editing");
          grip.addEventListener("pointerdown", function (ev) { startDrag(ev, el); });
        }
        el.setAttribute("data-key", String(opts.keyOf(it)));
        grid.appendChild(el);
      });
    }

    function draw() { drawChips(); drawArtists(); drawBar(); drawGrid(); }
    function load() { return opts.fetch().then(function (items) { st.items = items; draw(); }); }
    return { el: h("div", null, chips, artistRow, bar, hint, empty, grid), load: load };
  }

  // ---- wishlist + looking to buy -------------------------------------------
  // Two plain lists of cards. Only "Looking to buy" raises chat requests with owners.
  function plainListView(frame, cfg) {
    var search;
    var list = cardList({
      frame: frame,
      emptyText: cfg.emptyText,
      keyOf: function (it) { return it.cardId; },
      fetch: function () { return api("/api/" + cfg.kind).then(function (d) { return d.items; }); },
      saveOrder: function (keys) { return api("/api/order/" + cfg.kind, { method: "PUT", body: { cardIds: keys } }); },
      onEditing: function (on) { if (search) search.hidden = on; },
      controls: function (it, reload) {
        var rm = h("button", { class: "lpa-btn ghost small", type: "button", text: "Remove" });
        rm.addEventListener("click", function () {
          busy(rm, api("/api/" + cfg.kind + "/" + encodeURIComponent(it.cardId), { method: "DELETE" })).then(reload).then(refreshCounts)
            .catch(function (e) { flash(frame, e.message); });
        });
        return rm;
      },
    });
    search = cardSearch("Add a card: search by name or number", function (cid) {
      var b = h("button", { class: "lpa-btn small", type: "button", text: cfg.addLabel });
      b.addEventListener("click", function () {
        busy(b, api("/api/" + cfg.kind + "/" + encodeURIComponent(cid), { method: "PUT" })).then(function () { b.textContent = "Added"; b.disabled = true; return list.load(); })
          .then(refreshCounts).catch(function (e) { flash(frame, e.message); });
      });
      return b;
    });
    frame.appendChild(h("h2", { text: cfg.title }));
    frame.appendChild(h("p", { class: "muted", text: cfg.intro }));
    frame.appendChild(search); frame.appendChild(list.el);
    list.load().catch(function (e) { flash(frame, e.message); });
  }
  function viewWishlist(frame) {
    plainListView(frame, {
      kind: "wishlist", title: "Wishlist", addLabel: "Add to wishlist",
      emptyText: "Nothing on your wishlist yet. Search above, or use the Wishlist button on any card page.",
      intro: "Cards you would like to own. They show on your profile but do not send chat requests. To be put in touch with collectors who own a card, add it to Looking to buy.",
    });
  }
  function viewBuying(frame) {
    plainListView(frame, {
      kind: "buying", title: "Looking to buy", addLabel: "Add to Looking to buy",
      emptyText: "Nothing here yet. Search above, or use the Looking to buy button on any card page.",
      intro: S.me.isPublic
        ? "Cards you want to buy now. If a public collector or one of your friends owns one, you will both get a chat request."
        : "Cards you want to buy now. Your profile is private, so you only get a chat request when one of your friends owns one.",
    });
  }

  // ---- sets: tracked sets and your own folders, each a checklist ---------------
  var SETS_INDEX = null;
  function setsIndex() {
    if (SETS_INDEX) return Promise.resolve(SETS_INDEX);
    return fetch("/assets/sets-index.json").then(function (r) { return r.ok ? r.json() : {}; })
      .then(function (d) { SETS_INDEX = d || {}; return SETS_INDEX; }, function () { return {}; });
  }
  function viewSets(frame) {
    var grid = h("div", { class: "lps-grid" });
    var empty = h("p", { class: "muted" });
    var name = h("input", { class: "lpa-input", type: "text", maxlength: "40", placeholder: "New folder name, for example Mangas", "aria-label": "New folder name", autocomplete: "off" });
    var make = h("button", { class: "lpa-btn", type: "submit", text: "New folder" });
    var form = h("form", { class: "lpa-row lps-new", novalidate: true }, name, make);
    var open = {};   // folder id -> which panel is open ("add" or "all"), kept across reloads
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var v = name.value.trim();
      if (!v) return flash(frame, "Give the folder a name first.");
      busy(make, api("/api/folders", { method: "POST", body: { kind: "custom", name: v } }))
        .then(function (r) { name.value = ""; open[r.id] = "add"; return load(); })
        .catch(function (e) { flash(frame, e.message); });
    });

    function row(id, owned, action) {
      var c = card(id);
      return h("div", { class: "lps-row" + (owned ? " have" : "") }, cardImg(c),
        h("div", { class: "tx" }, cardLink(c, "t"), h("span", { class: "m", text: c.no + (c.p ? " \u00b7 " + c.p : "") })),
        owned ? h("span", { class: "lps-tick", title: "In your collection", text: "\u2713" }) : null, action);
    }

    function folderCard(f, sets, owned) {
      var isSet = f.kind === "set";
      var info = isSet ? sets[f.ref] : null;
      var ids = isSet ? (info ? info.c : []) : f.cardIds;
      var title = isSet ? (info ? info.n : "A set that is no longer listed") : f.name;
      var have = ids.filter(function (id) { return owned[id]; });
      var missing = ids.filter(function (id) { return !owned[id]; });
      var pct = ids.length ? Math.round(have.length / ids.length * 100) : 0;
      var box = h("section", { class: "lps-card", "data-folder": String(f.id) });
      box.appendChild(h("div", { class: "lps-head" },
        isSet && info ? h("a", { class: "lps-name", href: "/event/" + f.ref + "/", text: title }) : h("b", { class: "lps-name", text: title }),
        h("span", { class: "lps-pct", text: pct + "%" })));
      box.appendChild(h("p", { class: "lps-sub", text: have.length + " of " + ids.length + " \u00b7 " + (isSet ? "Set" : "Your folder") }));
      box.appendChild(h("div", { class: "lps-bar", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": String(pct), "aria-label": title + " completion" },
        h("i", { style: "width:" + pct + "%" })));

      if (!ids.length) {
        box.appendChild(h("p", { class: "lps-sub", text: isSet ? "This set has no cards listed." : "No cards yet. Use Add cards to fill it." }));
      } else if (!missing.length) {
        box.appendChild(h("p", { class: "lps-done", text: "Complete. You own every card." }));
      } else {
        box.appendChild(h("p", { class: "lps-label", text: "Missing " + missing.length }));
        var list = h("div", { class: "lps-list" });
        missing.slice(0, 4).forEach(function (id) { list.appendChild(row(id, false)); });
        box.appendChild(list);
        if (missing.length > 4) box.appendChild(h("p", { class: "lps-sub", text: "+" + (missing.length - 4) + " more missing" }));
      }

      var panel = h("div", { class: "lps-panel", hidden: true });
      function show(which) {
        open[f.id] = open[f.id] === which ? "" : which;
        draw();
      }
      function draw() {
        clear(panel);
        var which = open[f.id];
        panel.hidden = !which;
        if (which === "all") {
          ids.forEach(function (id) {
            var rm = null;
            if (!isSet) {
              rm = h("button", { class: "lpa-btn ghost small", type: "button", text: "Remove" });
              rm.addEventListener("click", function () {
                busy(rm, api("/api/folders/" + f.id + "/cards/" + encodeURIComponent(id), { method: "DELETE" })).then(load)
                  .catch(function (e) { flash(frame, e.message); });
              });
            }
            panel.appendChild(row(id, !!owned[id], rm));
          });
        } else if (which === "add") {
          var inFolder = {};
          ids.forEach(function (id) { inFolder[id] = true; });
          var input = h("input", { class: "lpa-input", type: "text", placeholder: "Search by name, number or tier (try: manga rare)", "aria-label": "Search cards to add", autocomplete: "off" });
          var results = h("div", { class: "lpa-results", hidden: true });
          var all = h("button", { class: "lpa-btn ghost small", type: "button", hidden: true });
          var found = [];
          function add(cardIds, btn) {
            return busy(btn, api("/api/folders/" + f.id + "/cards", { method: "POST", body: { cardIds: cardIds } })).then(load)
              .catch(function (e) { flash(frame, e.message); });
          }
          all.addEventListener("click", function () { add(found.slice(0, 1000), all); });
          input.addEventListener("input", function () {
            var term = input.value.trim().toLowerCase(), id;
            clear(results); found = [];
            if (term.length < 2) { results.hidden = true; all.hidden = true; return; }
            for (id in S.index) {
              var c = S.index[id];
              if (!inFolder[id] && (c.n + " " + c.no + " " + c.p).toLowerCase().indexOf(term) >= 0) found.push(id);
            }
            results.hidden = false;
            all.hidden = found.length < 2;
            all.textContent = "Add all " + found.length + " matches";
            if (!found.length) { results.appendChild(h("div", { class: "r muted", text: "No card matches that, or they are all in this folder." })); return; }
            found.slice(0, 30).forEach(function (cid) {
              var b = h("button", { class: "lpa-btn small", type: "button", text: "Add" });
              b.addEventListener("click", function () { add([cid], b); });
              results.appendChild(h("div", { class: "r", "data-card": cid }, mini(cid), b));
            });
            if (found.length > 30) results.appendChild(h("div", { class: "r muted", text: "Showing the first 30 of " + found.length + ". Keep typing to narrow it down." }));
          });
          panel.appendChild(input); panel.appendChild(all); panel.appendChild(results);
        }
      }

      var acts = h("div", { class: "lpa-row lps-acts" });
      if (!isSet) {
        var addB = h("button", { class: "lpa-btn small", type: "button", text: "Add cards" });
        addB.addEventListener("click", function () { show("add"); var i = panel.querySelector("input"); if (i) i.focus(); });
        acts.appendChild(addB);
      }
      if (ids.length) {
        var allB = h("button", { class: "lpa-btn ghost small", type: "button", text: "All " + ids.length + " cards" });
        allB.addEventListener("click", function () { show("all"); });
        acts.appendChild(allB);
      }
      if (!isSet) {
        var ren = h("button", { class: "lpa-btn ghost small", type: "button", text: "Rename" });
        ren.addEventListener("click", function () {
          var v = window.prompt("Folder name", f.name);
          if (v == null || !v.trim() || v.trim() === f.name) return;
          busy(ren, api("/api/folders/" + f.id, { method: "PATCH", body: { name: v.trim() } })).then(load).catch(function (e) { flash(frame, e.message); });
        });
        acts.appendChild(ren);
      }
      var del = h("button", { class: "lpa-btn ghost small", type: "button", text: isSet ? "Stop tracking" : "Delete" });
      del.addEventListener("click", function () {
        if (!isSet && !window.confirm("Delete the folder \u201c" + f.name + "\u201d? The cards stay in your collection.")) return;
        busy(del, api("/api/folders/" + f.id, { method: "DELETE" })).then(load).catch(function (e) { flash(frame, e.message); });
      });
      acts.appendChild(del);
      box.appendChild(acts);
      box.appendChild(panel);
      draw();
      return box;
    }

    function load() {
      return Promise.all([api("/api/folders"), api("/api/collection"), setsIndex()]).then(function (r) {
        var owned = {};
        r[1].items.forEach(function (it) { owned[it.cardId] = true; });
        clear(grid);
        r[0].items.forEach(function (f) { grid.appendChild(folderCard(f, r[2], owned)); });
        empty.textContent = r[0].items.length ? "" : "Nothing here yet. Open any set from Chase sets and press Track this set, or make a folder of your own above.";
      });
    }

    frame.appendChild(h("h2", { text: "Sets" }));
    frame.appendChild(h("p", { class: "muted" }, "Sets you are chasing and folders you made, each a checklist against your collection. A card counts once it is in your ",
      h("a", { href: "/account/#collection", text: "collection" }), ". Find sets to track under ", h("a", { href: "/events/", text: "Chase sets" }), "."));
    frame.appendChild(form); frame.appendChild(empty); frame.appendChild(grid);
    load().catch(function (e) { flash(frame, e.message); });
  }

  // ---- collection ----------------------------------------------------------
  // The two views inside Collection: every card you own, and the ones you have for sale.
  function collectionSegs(active) {
    var nAll = h("span", { class: "n" }), nSale = h("span", { class: "n" });
    var el = h("div", { class: "lpa-segs", role: "group", "aria-label": "Collection views" },
      h("a", { href: "/account/#collection", class: "lpa-seg" + (active === "cards" ? " on" : ""), "data-seg": "cards" }, "All my cards", nAll),
      h("a", { href: "/account/#listings", class: "lpa-seg" + (active === "listings" ? " on" : ""), "data-seg": "listings" }, "Active listings", nSale));
    return { el: el, set: function (items) {
      nAll.textContent = String(items.length);
      nSale.textContent = String(items.filter(function (it) { return it.listing; }).length);
    } };
  }

  // Everything this member has on the Marketplace right now.
  function viewMyListings(frame) {
    var segs = collectionSegs("listings");
    var list = h("ul", { class: "lpa-list lpa-sales" });
    var note = h("p", { class: "muted" });
    function load() {
      return api("/api/collection").then(function (d) {
        segs.set(d.items);
        var mine = d.items.filter(function (it) { return it.listing; });
        mine.sort(function (a, b) { return b.listing.at - a.listing.at; });
        clear(list); clear(note);
        if (!mine.length) {
          note.appendChild(document.createTextNode("You have nothing listed for sale. Open "));
          note.appendChild(h("a", { href: "/account/#collection", text: "All my cards" }));
          note.appendChild(document.createTextNode(" and press List for sale on a card."));
          return;
        }
        note.textContent = mine.length + (mine.length === 1 ? " card" : " cards") + " on the Marketplace right now. Anyone interested sends you a chat request.";
        mine.forEach(function (it) {
          var c = card(it.cardId), l = it.listing;
          var down = h("button", { class: "lpa-btn ghost small", type: "button", text: "Remove listing" });
          down.addEventListener("click", function () {
            busy(down, api("/api/listings/" + l.id, { method: "DELETE" })).then(load).catch(function (e) { flash(frame, e.message); });
          });
          list.appendChild(h("li", { "data-listing": String(l.id) },
            h("div", { class: "lpa-mini" },
              h("a", { href: "/api/listings/" + l.id + "/photo?v=" + l.v, target: "_blank", rel: "noopener", title: "See your photo full size" },
                h("img", { src: "/api/listings/" + l.id + "/photo?s=t&v=" + l.v, alt: "Your photo of " + c.n + " " + c.no, loading: "lazy" })),
              h("div", { class: "tx" }, h("b", null, cardLink(c, "t")),
                h("span", { class: "muted", text: c.no + (c.p ? " · " + c.p : "") }),
                h("div", { class: "g", text: gradeLabel(it.grader, it.grade) + " · " + (l.trades ? "Open to trades" : "Cash only") }),
                h("div", { class: "muted", text: "Listed " + when(l.at) }))),
            h("div", { class: "lpa-price", text: money(l.price) }),
            h("div", { class: "lpa-row" },
              h("a", { class: "lpa-btn small", href: "/account/#list/" + it.id, text: "Edit listing" }), down,
              c.s ? h("a", { class: "lpa-btn ghost small", href: "/card/" + c.s + "/", text: "View on card page" }) : null)));
        });
      });
    }
    frame.appendChild(h("h2", { text: "Collection" }));
    frame.appendChild(segs.el);
    frame.appendChild(note); frame.appendChild(list);
    frame.appendChild(h("p", null, h("a", { href: "/marketplace/", text: "Open the Marketplace →" })));
    load().catch(function (e) { flash(frame, e.message); });
  }

  // ---- alerts ----------------------------------------------------------------
  // News about cards on your Looking to buy list: someone you can be matched with
  // added one to their collection, or someone listed one for sale.
  function viewAlerts(frame) {
    frame.appendChild(h("h2", { text: "Alerts" }));
    frame.appendChild(h("p", { class: "muted" }, "You are alerted here when a card on your ",
      h("a", { href: "/account/#buying", text: "Looking to buy" }),
      " list is added to a collector's collection (they are sent a chat request with you at the same time), and when someone lists one for sale."));
    var list = h("ul", { class: "lpa-list" });
    frame.appendChild(list);
    api("/api/alerts").then(function (d) {
      if (!d.items.length) { frame.appendChild(h("p", { class: "muted", text: "No alerts yet. Add the cards you are after to Looking to buy and they will show up here." })); return; }
      d.items.forEach(function (a) {
        var c = card(a.cardId);
        var who = a.whoVisible ? h("a", { href: profileHref(a.who), text: a.who }) : h("span", { class: "who", text: a.who });
        var line, go;
        if (a.kind === "listed") {
          var l = a.listing || {};
          line = h("div", { class: "muted" }, who, " listed this card for sale" + (l.price ? " for " + money(l.price) : "") +
            (l.grader ? " · " + (l.grader === "raw" ? "Raw" : gradeLabel(l.grader, l.grade)) : "") + " · " + (l.trades ? "open to trades" : "cash only") + ".");
          go = h("a", { class: "lpa-btn small", href: c.s ? "/card/" + c.s + "/" : "/marketplace/", text: "See listing" });
        } else {
          line = h("div", { class: "muted" }, who, " added this card to their collection. A chat request was sent to you both.");
          go = h("a", { class: "lpa-btn small", href: "/account/#requests", text: "Chat requests" });
        }
        list.appendChild(h("li", { "data-alert": a.kind, class: a.unseen ? "new" : "" },
          mini(a.cardId, [line, h("div", { class: "muted", text: when(a.at) })]),
          h("div", { class: "lpa-row" }, a.unseen ? h("span", { class: "lpa-new", text: "New" }) : null, go)));
      });
      // Seeing the list is what marks them as seen.
      if (d.items.some(function (a) { return a.unseen; })) {
        api("/api/alerts/seen", { method: "POST", body: {} }).then(refreshCounts).catch(function () {});
      }
    }).catch(function (e) { flash(frame, e.message); });
  }

  function viewCollection(frame) {
    var search, segs = collectionSegs("cards");
    var list = cardList({
      frame: frame,
      emptyText: "Nothing in your collection yet. Search above, or use the Collection button on any card page.",
      keyOf: function (it) { return it.id; },
      fetch: function () { return api("/api/collection").then(function (d) { segs.set(d.items); return d.items; }); },
      saveOrder: function (keys) { return api("/api/order/collection", { method: "PUT", body: { ids: keys } }); },
      onEditing: function (on) { if (search) search.hidden = on; },
      artists: true,
      stack: {
        on: !!S.me.stacking,
        save: function (on) { return api("/api/me", { method: "PATCH", body: { stacking: on } }).then(function () { S.me.stacking = on; }); },
      },
      label: function (it) { return gradeLabel(it.grader, it.grade) + (it.listing ? " · for sale" : ""); },
      controls: function (it, reload) {
        var sel = gradeSelect(it.grader + ":" + it.grade);
        sel.addEventListener("change", function () {
          var g = splitGrade(sel.value);
          api("/api/collection/" + it.id, { method: "PATCH", body: g })
            .then(function () { it.grader = g.grader; it.grade = g.grade; }).catch(function (e) { flash(frame, e.message); });
        });
        var rm = h("button", { class: "lpa-btn ghost small", type: "button", text: "Remove" });
        rm.addEventListener("click", function () {
          busy(rm, api("/api/collection/" + it.id, { method: "DELETE" })).then(reload).catch(function (e) { flash(frame, e.message); });
        });
        if (it.listing) rm.title = "Removing this card also takes its listing down";
        var sell = h("a", { class: "lpa-btn small" + (it.listing ? " ghost" : ""), href: "/account/#list/" + it.id,
          text: it.listing ? "Edit listing" : "List for sale" });
        return [forSale(it.listing), sel, rm, sell];
      },
    });
    search = cardSearch("Add a card you own: search by name or number", function (cid) {
      var sel = gradeSelect("raw:");
      var b = h("button", { class: "lpa-btn small", type: "button", text: "Add" });
      b.addEventListener("click", function () {
        var g = splitGrade(sel.value);
        busy(b, api("/api/collection", { method: "POST", body: { cardId: cid, grader: g.grader, grade: g.grade } }))
          .then(function () { b.textContent = "Added"; return list.load(); }).then(refreshCounts).catch(function (e) { flash(frame, e.message); });
      });
      return h("div", { class: "lpa-row" }, sel, b);
    });
    frame.appendChild(h("h2", { text: "Collection" }));
    frame.appendChild(segs.el);
    frame.appendChild(h("p", { class: "muted", text: S.me.isPublic
      ? "Cards you own, with their grade. Your profile is public, so you get a chat request when a public collector or a friend is looking to buy one of these. Press List for sale on a card to put it on the Marketplace."
      : "Cards you own, with their grade. Your profile is private, so only your friends can see this, and you only get a chat request when a friend is looking to buy one. Press List for sale on a card to put it on the Marketplace: a listing is public and shows your username." }));
    frame.appendChild(search); frame.appendChild(list.el);
    list.load().catch(function (e) { flash(frame, e.message); });
  }

  // ---- list a card for sale ---------------------------------------------------
  // The photo is shrunk and re-saved in the browser before it is sent. That keeps
  // uploads small and drops the location and device details phones put in photos.
  function fitPhoto(img, side, maxChars) {
    var w = img.naturalWidth, ht = img.naturalHeight;
    if (!w || !ht) throw new Error("That photo could not be read. Try a JPG or PNG.");
    for (var attempt = 0; attempt < 7; attempt++) {
      var scale = Math.min(1, side / Math.max(w, ht));
      var canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(w * scale)); canvas.height = Math.max(1, Math.round(ht * scale));
      var ctx = canvas.getContext("2d");
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      var quality = [0.82, 0.7, 0.58];
      for (var i = 0; i < quality.length; i++) {
        var data = canvas.toDataURL("image/jpeg", quality[i]);
        if (data.slice(0, 23) !== "data:image/jpeg;base64,") throw new Error("That photo could not be read. Try a JPG or PNG.");
        if (data.length - 23 <= maxChars) return data.slice(23);
      }
      side = Math.round(side * 0.8);
    }
    throw new Error("That photo is too large to upload. Try a different one.");
  }
  function shrinkPhoto(file) {
    return new Promise(function (resolve, reject) {
      var bad = new Error("That photo could not be read. Try a JPG or PNG.");
      if (!file || !/^image\//.test(file.type || "image/")) return reject(bad);
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        try { resolve({ full: fitPhoto(img, 1100, 300000), thumb: fitPhoto(img, 480, 70000) }); }
        catch (e) { reject(e); }
        URL.revokeObjectURL(url);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(bad); };
      img.src = url;
    });
  }

  function viewListing(frame, entryId) {
    frame.appendChild(h("p", null, h("a", { href: "/account/#collection", text: "← Collection" })));
    api("/api/collection").then(function (d) {
      var it = null;
      d.items.forEach(function (x) { if (x.id === entryId) it = x; });
      if (!it) { frame.appendChild(h("p", { class: "note", text: "That card is not in your collection. Add it to your collection first, then list it." })); return; }
      var existing = it.listing, c = card(it.cardId), shrunk = null;

      var file = h("input", { type: "file", id: "lpa-photo", accept: "image/*" });
      var preview = h("div", { class: "lpa-photo" });
      var photoNote = h("p", { class: "hint", text: "A clear photo of your own card or slab, front side. Everyone can see it on the listing. It is shrunk before upload, which also removes any location data from the photo." });
      function showPreview(src) {
        clear(preview).appendChild(h("img", { src: src, alt: "The photo on your listing" }));
      }
      if (existing) showPreview("/api/listings/" + existing.id + "/photo?v=" + existing.v);
      else preview.appendChild(h("span", { text: "No photo yet" }));
      file.addEventListener("change", function () {
        var f = file.files && file.files[0];
        if (!f) return;
        shrunk = null; submit.disabled = true;
        shrinkPhoto(f).then(function (p) {
          shrunk = p; submit.disabled = false;
          showPreview("data:image/jpeg;base64," + p.full);
        }).catch(function (e) { submit.disabled = false; file.value = ""; flash(form, e.message); });
      });

      var price = h("input", { type: "text", id: "lpa-price", inputmode: "decimal", autocomplete: "off", maxlength: "14", placeholder: "0",
        value: existing ? money(existing.price).slice(1) : "" });
      var cash = h("input", { type: "radio", name: "deal", id: "lpa-deal-cash", checked: !!existing && !existing.trades });
      var trade = h("input", { type: "radio", name: "deal", id: "lpa-deal-trade", checked: !!existing && existing.trades });
      var submit = h("button", { class: "lpa-btn", type: "submit", text: existing ? "Save changes" : "Post listing" });
      var cancel = h("a", { class: "lpa-btn ghost", href: "/account/#collection", text: "Cancel" });
      var buttons = h("div", { class: "lpa-row", style: "margin-top:18px" }, submit, cancel);

      var form = h("form", { class: "lpa-form lpa-listing", novalidate: true },
        h("label", { for: "lpa-photo", text: existing ? "Photo of your card (choose a new one to replace it)" : "Photo of your card" }),
        preview, file, photoNote,
        h("label", { for: "lpa-price", text: "Price (US dollars)" }),
        h("div", { class: "lpa-money" }, h("span", { text: "$" }), price),
        h("label", { text: "What will you accept?" }),
        h("label", { class: "check", for: "lpa-deal-cash" }, cash, h("span", null, h("b", { text: "Cash only. " }), "You are looking for payment, not trades.")),
        h("label", { class: "check", for: "lpa-deal-trade" }, trade, h("span", null, h("b", { text: "Open to trades. " }), "You will consider trade offers as well as cash.")),
        buttons);

      form.addEventListener("submit", function (ev) {
        ev.preventDefault();
        if (!existing && !shrunk) return flash(form, "Add a photo of the card you are listing.");
        if (!price.value.trim()) return flash(form, "Enter the price you are asking.");
        if (!cash.checked && !trade.checked) return flash(form, "Choose whether you accept trades or want cash only.");
        var body = { price: price.value.trim(), trades: trade.checked };
        if (shrunk) { body.photo = shrunk.full; body.thumb = shrunk.thumb; }
        if (!existing) body.collectionId = it.id;
        busy(submit, api(existing ? "/api/listings/" + existing.id : "/api/listings", { method: existing ? "PATCH" : "POST", body: body }))
          .then(function () {
            clear(frame);
            frame.appendChild(h("h2", { text: existing ? "Listing updated" : "Your card is listed" }));
            var cents = Math.round(parseFloat(body.price.replace(/[$,\s]/g, "")) * 100);
            frame.appendChild(h("p", { class: "ok", text: c.n + " (" + c.no + ") is on the Marketplace" + (cents ? " for " + money(cents) : "") + ". Anyone interested sends you a chat request, which you can accept or decline." }));
            frame.appendChild(h("div", { class: "lpa-row" },
              c.s ? h("a", { class: "lpa-btn", href: "/card/" + c.s + "/", text: "See it on the card page" }) : null,
              h("a", { class: "lpa-btn ghost", href: "/marketplace/", text: "Open the Marketplace" }),
              h("a", { class: "lpa-btn ghost", href: "/account/#collection", text: "Back to collection" })));
          })
          .catch(function (e) { flash(form, e.message); });
      });

      if (existing) {
        var down = h("button", { class: "lpa-btn danger", type: "button", text: "Remove listing" });
        down.addEventListener("click", function () {
          busy(down, api("/api/listings/" + existing.id, { method: "DELETE" }))
            .then(function () { location.hash = "#listings"; }).catch(function (e) { flash(form, e.message); });
        });
        buttons.appendChild(down);
      }

      frame.appendChild(h("h2", { text: existing ? "Edit your listing" : "List this card for sale" }));
      frame.appendChild(mini(it.cardId, h("div", { class: "g", text: gradeLabel(it.grader, it.grade) })));
      frame.appendChild(h("p", { class: "muted", text: "Your listing appears on this card's page and on the Marketplace, where anyone can see it. A buyer who is interested sends you a chat request; nothing opens until you accept it." +
        (S.me.isPublic ? "" : " Your profile is private: the listing shows your username, and the rest of your profile stays hidden.") }));
      frame.appendChild(form);
      frame.appendChild(tradeNotice());
    }).catch(function (e) { flash(frame, e.message); });
  }

  function refreshCounts() {
    return refreshMe().then(function () {
      var map = { requests: S.counts.requests, chats: S.counts.unread, friends: S.counts.friendRequests, alerts: S.counts.alerts };
      Array.prototype.forEach.call(root.querySelectorAll(".lpa-tabs a"), function (a) {
        var n = map[a.getAttribute("data-tab")], badge = a.querySelector(".lpa-badge");
        if (badge) a.removeChild(badge);
        if (n) a.appendChild(h("span", { class: "lpa-badge", text: String(n) }));
      });
    }).catch(function () {});
  }

  // ---- chat requests -------------------------------------------------------
  function viewRequests(frame) {
    frame.appendChild(h("h2", { text: "Chat requests" }));
    frame.appendChild(h("p", { class: "muted", text: "When a card one member is looking to buy is in another's collection, both get a request here. Public accounts are matched with each other; a private account is only matched with its friends. When someone is interested in a card you listed for sale, their request comes here too. A chat opens only if both of you accept." }));
    frame.appendChild(tradeNotice());
    var body = h("div"); frame.appendChild(body);
    function load() {
      return api("/api/requests").then(function (d) {
        clear(body);
        var groups = { todo: [], waiting: [], connected: [] };
        d.items.forEach(function (r) { (r.connected ? groups.connected : r.mine === "pending" ? groups.todo : groups.waiting).push(r); });
        if (!d.items.length) body.appendChild(h("p", { class: "muted", text: "No chat requests yet." }));
        section("Needs your answer", groups.todo, function (r) {
          var yes = h("button", { class: "lpa-btn small", type: "button", text: "Accept" });
          var no = h("button", { class: "lpa-btn ghost small", type: "button", text: "Decline" });
          function answer(btn, action) {
            busy(btn, api("/api/requests/" + r.id, { method: "POST", body: { action: action } })).then(function (res) {
              if (res.connected) { location.hash = "#chat/" + res.chatId; return; }
              return load().then(refreshCounts);
            }).catch(function (e) { flash(frame, e.message); });
          }
          yes.addEventListener("click", function () { answer(yes, "accept"); });
          no.addEventListener("click", function () { answer(no, "decline"); });
          return h("div", { class: "lpa-row" }, yes, no);
        });
        section("Waiting for them", groups.waiting, function (r) {
          return h("span", { class: "muted", text: r.listing && r.role === "buyer" ? "Request sent. Waiting for the seller's answer." : "You accepted. Waiting for their answer." });
        });
        section("Connected", groups.connected, function (r) { return h("a", { class: "lpa-btn small", href: "/account/#chat/" + r.chatId, text: "Open chat" }); });
      });
    }
    function section(title, items, action) {
      if (!items.length) return;
      body.appendChild(h("h3", { text: title }));
      body.appendChild(h("ul", { class: "lpa-list" }, items.map(function (r) {
        // A private account's profile is for its friends only, so its name is shown without a link.
        var who = !r.other ? "A private collector" : r.otherVisible ? h("a", { href: profileHref(r.other), text: r.other }) : h("span", { class: "who", text: r.other });
        var price = r.listing && r.listing.price ? " for " + money(r.listing.price) : "";
        var line = r.listing
          ? (r.role === "buyer"
            ? h("span", { class: "muted" }, "You asked about ", who, "'s listing of this card" + price + ".")
            : h("span", { class: "muted" }, who, " is interested in your listing of this card" + price + "."))
          : r.role === "buyer"
            ? h("span", { class: "muted" }, who, " has this card in their collection. You are looking to buy it.")
            : h("span", { class: "muted" }, who, " is looking to buy this card. It is in your collection.");
        return h("li", { "data-request": String(r.id) }, mini(r.cardId, h("div", null, line)), action(r));
      })));
    }
    load().catch(function (e) { flash(frame, e.message); });
  }

  // ---- chats ---------------------------------------------------------------
  function preview(last) {
    if (!last) return "";
    return last.kind === "connected" ? "Connected about " + card(last.body).n : last.body;
  }
  function viewChats(frame) {
    frame.appendChild(h("h2", { text: "Chats" }));
    api("/api/chats").then(function (d) {
      if (!d.items.length) { frame.appendChild(h("p", { class: "muted", text: "No chats yet. A chat opens when you and another collector both accept a chat request." })); return; }
      frame.appendChild(h("ul", { class: "lpa-list" }, d.items.map(function (c) {
        return h("li", null,
          h("div", null, h("a", { class: "who", href: "/account/#chat/" + c.id, text: c.other }),
            c.unread ? h("span", { class: "lpa-badge", text: String(c.unread) }) : null,
            h("div", { class: "muted", text: preview(c.last).slice(0, 90) })),
          h("span", { class: "muted", text: c.last ? when(c.last.at) : "" }));
      })));
    }).catch(function (e) { flash(frame, e.message); });
  }

  function viewChat(frame, id) {
    var log = h("div", { class: "lpa-chat", "aria-live": "polite" });
    var box = h("textarea", { maxlength: "1000", placeholder: "Write a message", "aria-label": "Message" });
    var send = h("button", { class: "lpa-btn", type: "submit", text: "Send" });
    var form = h("form", { class: "lpa-compose" }, box, send);
    var head = h("div", { class: "lpa-row", style: "justify-content:space-between" });
    var note = h("div");
    var lastId = 0, other = null;
    frame.appendChild(h("p", null, h("a", { href: "/account/#chats", text: "← All chats" })));
    frame.appendChild(head); frame.appendChild(note); frame.appendChild(tradeNotice()); frame.appendChild(log); frame.appendChild(form);

    function draw(d) {
      if (other === null) {
        other = d.other;
        head.appendChild(h("h2", { style: "margin:0;border:0" }, "Chat with ", d.otherVisible ? h("a", { href: profileHref(other), text: other }) : other));
        var block = h("button", { class: "lpa-btn ghost small", type: "button", text: d.blockedByMe ? "Unblock" : "Block" });
        block.addEventListener("click", function () {
          var p = block.textContent === "Block" ? api("/api/blocks", { method: "POST", body: { username: other } })
            : api("/api/blocks/" + encodeURIComponent(other), { method: "DELETE" });
          busy(block, p).then(route).catch(function (e) { flash(frame, e.message); });
        });
        var report = h("button", { class: "lpa-btn danger small", type: "button", text: "Report" });
        report.addEventListener("click", function () { reportForm(note, other, id); });
        head.appendChild(h("div", { class: "lpa-row" }, block, report));
      }
      if (d.blocked) { box.disabled = true; send.disabled = true; box.placeholder = "You can no longer message each other."; }
      d.messages.forEach(function (m) {
        lastId = Math.max(lastId, m.id);
        if (m.kind === "connected") {
          log.appendChild(h("div", { class: "lpa-msg sys" }, "You connected about ", cardLink(card(m.body), "t"), " (" + card(m.body).no + ")"));
        } else {
          log.appendChild(h("div", { class: "lpa-msg" + (m.mine ? " mine" : "") }, m.body, h("time", { text: when(m.at) })));
        }
      });
      if (d.messages.length) log.scrollTop = log.scrollHeight;
    }
    function poll() {
      return api("/api/chats/" + id + "/messages?after=" + lastId).then(draw);
    }
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var text = box.value.trim();
      if (!text) return;
      busy(send, api("/api/chats/" + id + "/messages", { method: "POST", body: { body: text } }))
        .then(function () { box.value = ""; return poll(); }).catch(function (e) { flash(frame, e.message); });
    });
    box.addEventListener("keydown", function (ev) {
      if (ev.key === "Enter" && !ev.shiftKey) { ev.preventDefault(); form.requestSubmit(); }
    });
    poll().then(function () { refreshCounts(); S.timer = setInterval(function () { if (!document.hidden) poll().catch(function () {}); }, 6000); })
      .catch(function (e) { clear(frame).appendChild(h("p", { class: "error", text: e.message })); });
  }

  function reportForm(where, username, chatId) {
    var reason = h("textarea", { maxlength: "1000", placeholder: "What happened?", "aria-label": "What happened?" });
    var send = h("button", { class: "lpa-btn danger small", type: "submit", text: "Send report" });
    var cancel = h("button", { class: "lpa-btn ghost small", type: "button", text: "Cancel" });
    var form = h("form", { class: "lpa-form note" },
      h("b", { text: "Report " + username }),
      h("p", { class: "hint", text: chatId ? "The people who keep Log Pose will be able to read this chat in order to look into your report." : "The people who keep Log Pose will review this." }),
      reason, h("div", { class: "lpa-row", style: "margin-top:8px" }, send, cancel));
    cancel.addEventListener("click", function () { clear(where); });
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var body = { username: username, reason: reason.value };
      if (chatId) body.chatId = chatId;
      busy(send, api("/api/reports", { method: "POST", body: body }))
        .then(function () { clear(where).appendChild(h("p", { class: "ok", text: "Report sent. Thank you." })); })
        .catch(function (e) { flash(form, e.message); });
    });
    clear(where).appendChild(form);
  }

  // ---- friends -------------------------------------------------------------
  function viewFriends(frame) {
    frame.appendChild(h("h2", { text: "Friends" }));
    frame.appendChild(h("p", { class: "muted", text: "Friends can see each other's lists, even when a profile is private." }));
    var input = h("input", { class: "lpa-input", type: "text", placeholder: "Find a public profile by username", "aria-label": "Find a public profile by username", autocomplete: "off" });
    var results = h("div", { class: "lpa-results", hidden: true }), t = null;
    input.addEventListener("input", function () {
      clearTimeout(t);
      var term = input.value.trim();
      if (term.length < 2) { results.hidden = true; return; }
      t = setTimeout(function () {
        api("/api/users/search?q=" + encodeURIComponent(term)).then(function (d) {
          clear(results); results.hidden = false;
          if (!d.items.length) { results.appendChild(h("div", { class: "r muted", text: "No public profile starts with that." })); return; }
          d.items.forEach(function (u) {
            results.appendChild(h("div", { class: "r" }, h("span", null, h("a", { class: "who", href: profileHref(u.username), text: u.username }), " ", betaBadge(u)),
              h("a", { class: "lpa-btn ghost small", href: profileHref(u.username), text: "View profile" })));
          });
        }).catch(function (e) { flash(frame, e.message); });
      }, 250);
    });
    frame.appendChild(h("div", { class: "lpa-search" }, input, results));
    var body = h("div"); frame.appendChild(body);
    function act(btn, username, action) {
      busy(btn, api("/api/friends/" + encodeURIComponent(username), { method: "POST", body: { action: action } }))
        .then(load).then(refreshCounts).catch(function (e) { flash(frame, e.message); });
    }
    function list(title, items, buttons) {
      if (!items.length) return;
      body.appendChild(h("h3", { text: title }));
      body.appendChild(h("ul", { class: "lpa-list" }, items.map(function (u) {
        return h("li", null, h("span", null, h("a", { class: "who", href: profileHref(u.username), text: u.username }), " ", betaBadge(u)), h("div", { class: "lpa-row" }, buttons(u)));
      })));
    }
    function btn(label, cls, username, action) {
      var b = h("button", { class: "lpa-btn small " + cls, type: "button", text: label });
      b.addEventListener("click", function () { act(b, username, action); });
      return b;
    }
    function load() {
      return api("/api/friends").then(function (d) {
        clear(body);
        list("Friend requests", d.incoming, function (u) { return [btn("Accept", "", u.username, "accept"), btn("Decline", "ghost", u.username, "decline")]; });
        list("Your friends", d.friends, function (u) { return [h("a", { class: "lpa-btn ghost small", href: profileHref(u.username), text: "View" }), btn("Remove", "ghost", u.username, "remove")]; });
        list("Requests you sent", d.outgoing, function (u) { return [btn("Cancel", "ghost", u.username, "remove")]; });
        if (!d.incoming.length && !d.friends.length && !d.outgoing.length) body.appendChild(h("p", { class: "muted", text: "No friends yet. Search for a public profile above to send a request." }));
      });
    }
    load().catch(function (e) { flash(frame, e.message); });
  }

  // ---- another person's profile ---------------------------------------------
  function renderProfile(username) {
    var frame = h("div");
    clear(root).appendChild(h("div", null, h("p", null, h("a", { href: "/account/#friends", text: "← Your account" })), frame));
    api("/api/users/" + encodeURIComponent(username)).then(function (p) {
      var note = h("div");
      frame.appendChild(h("h1", null, p.username, " ", betaBadge(p)));
      frame.appendChild(h("p", { class: "muted", text: (p.isPublic ? "Public profile" : "Private profile") +
        (p.relation === "friends" ? " · your friend" : p.relation === "self" ? " · this is you" : "") }));
      if (p.bio) frame.appendChild(h("p", { class: "lpa-bio", text: p.bio }));
      var links = h("p", { class: "lpa-profile-links" });
      if (p.instagram) links.appendChild(h("a", { href: "https://www.instagram.com/" + encodeURIComponent(p.instagram) + "/", target: "_blank", rel: "noopener nofollow ugc", text: "Instagram: @" + p.instagram }));
      if (/^https:\/\//i.test(p.refsUrl || "")) links.appendChild(h("a", { href: p.refsUrl, target: "_blank", rel: "noopener nofollow ugc", text: "Refs (opens " + hostOf(p.refsUrl) + ")" }));
      if (links.firstChild) frame.appendChild(links);
      if (p.relation !== "self") frame.appendChild(tradeNotice());

      if (p.relation !== "self") {
        var row = h("div", { class: "lpa-row" });
        var label = { none: "Add friend", requested: "Request sent", invited: "Accept friend request", friends: "Remove friend" }[p.relation];
        var fb = h("button", { class: "lpa-btn small" + (p.relation === "friends" ? " ghost" : ""), type: "button", text: label });
        if (p.relation === "requested") fb.disabled = true;
        fb.addEventListener("click", function () {
          var call = p.relation === "friends" ? api("/api/friends/" + encodeURIComponent(p.username), { method: "POST", body: { action: "remove" } })
            : p.relation === "invited" ? api("/api/friends/" + encodeURIComponent(p.username), { method: "POST", body: { action: "accept" } })
            : api("/api/friends", { method: "POST", body: { username: p.username } });
          busy(fb, call).then(function () { renderProfile(p.username); }).catch(function (e) { flash(frame, e.message); });
        });
        var block = h("button", { class: "lpa-btn ghost small", type: "button", text: "Block" });
        block.addEventListener("click", function () {
          busy(block, api("/api/blocks", { method: "POST", body: { username: p.username } }))
            .then(function () { location.href = "/account/#friends"; }).catch(function (e) { flash(frame, e.message); });
        });
        var report = h("button", { class: "lpa-btn danger small", type: "button", text: "Report" });
        report.addEventListener("click", function () { reportForm(note, p.username, null); });
        row.appendChild(fb); row.appendChild(block); row.appendChild(report);
        frame.appendChild(row); frame.appendChild(note);
      }
      if (p.wishlist === null) {
        frame.appendChild(h("p", { class: "note", text: "This profile is private. Its lists are visible to friends only." }));
        return;
      }
      frame.appendChild(h("h2", { text: "Collection (" + p.collection.length + ")" }));
      // A member who has Stacking on shows duplicate copies as one tile with a count.
      var theirs = p.stacking ? stacksOf(p.collection) : p.collection.map(function (it) { return [it]; });
      frame.appendChild(p.collection.length ? h("div", { class: "lpa-grid", id: "lpa-their-collection" }, theirs.map(function (copies) {
        if (copies.length === 1) return tile(copies[0].cardId, [forSale(copies[0].listing), h("div", { class: "g", text: gradeLabel(copies[0].grader, copies[0].grade) })]);
        var el = tile(copies[0].cardId, [h("span", { class: "lpa-count", title: copies.length + " copies", text: "×" + copies.length }), stackSale(copies),
          h("div", { class: "g", text: gradeSummary(copies) })]);
        el.classList.add("stack");
        return el;
      })) : h("p", { class: "muted", text: "Nothing listed." }));
      var theirBuying = p.buying || [];
      frame.appendChild(h("h2", { text: "Looking to buy (" + theirBuying.length + ")" }));
      frame.appendChild(theirBuying.length ? h("div", { class: "lpa-grid", id: "lpa-their-buying" }, theirBuying.map(function (cid) { return tile(cid); }))
        : h("p", { class: "muted", text: "Nothing listed." }));
      frame.appendChild(h("h2", { text: "Wishlist (" + p.wishlist.length + ")" }));
      frame.appendChild(p.wishlist.length ? h("div", { class: "lpa-grid", id: "lpa-their-wishlist" }, p.wishlist.map(function (cid) { return tile(cid); }))
        : h("p", { class: "muted", text: "Nothing listed." }));
    }).catch(function (e) {
      frame.appendChild(h("h1", { text: "Profile not found" }));
      frame.appendChild(h("p", { class: "note", text: e.message }));
    });
  }
  function hostOf(url) { try { return new URL(url).hostname.replace(/^www\./, ""); } catch (e) { return "link"; } }

  // ---- profile + settings ----------------------------------------------------
  function viewSettings(frame) {
    var ig = h("input", { type: "text", id: "lpa-ig", value: S.me.instagram, maxlength: "60", autocapitalize: "off", spellcheck: "false", placeholder: "your.username" });
    var refs = h("input", { type: "url", id: "lpa-refs", value: S.me.refsUrl, maxlength: "300", placeholder: "https://…" });
    var pub = h("input", { type: "radio", name: "vis", id: "lpa-set-public", checked: S.me.isPublic });
    var priv = h("input", { type: "radio", name: "vis", id: "lpa-set-private", checked: !S.me.isPublic });
    var bio = h("textarea", { id: "lpa-bio", maxlength: "200", rows: "3", placeholder: "What you collect, what you are chasing, where you trade…" });
    bio.value = S.me.bio || "";
    var bioLeft = h("span", { class: "hint" });
    var countBio = function () { bioLeft.textContent = (200 - bio.value.length) + " characters left"; };
    bio.addEventListener("input", countBio); countBio();
    var save = h("button", { class: "lpa-btn", type: "submit", text: "Save profile" });
    var saved = h("span", { class: "ok" });
    var form = h("form", { class: "lpa-form" },
      h("label", { text: "Username" }), h("p", { style: "margin:0" }, h("b", { text: S.me.username }), " ",
        h("a", { href: profileHref(S.me.username), text: "View your profile" })),
      h("label", { text: "Who can see your account?" }),
      h("label", { class: "check", for: "lpa-set-private" }, priv, h("span", null, h("b", { text: "Private. " }), "Only friends you accept can see your lists, and you only get chat requests with friends. You cannot be found in search and never appear in Collections. If you list a card for sale, that listing is public and shows your username.")),
      h("label", { class: "check", for: "lpa-set-public" }, pub, h("span", null, h("b", { text: "Public. " }), "Anyone signed in can find you and see your lists, bio and links, and your profile can appear in Collections. You get chat requests with any public collector who owns a card you are looking to buy, or is looking to buy a card you own. Cards you list for sale can be seen by everyone.")),
      h("label", { for: "lpa-bio", text: "Bio" }), bio,
      h("p", { class: "hint" }, "Shown on your profile. If your profile is public it is also shown with your collection in ", h("a", { href: "/collections/", text: "Collections" }), ". ", bioLeft),
      h("label", { for: "lpa-ig", text: "Instagram" }), ig, h("p", { class: "hint", text: "Your username or profile link. Shown on your profile." }),
      h("label", { for: "lpa-refs", text: "Refs link" }), refs, h("p", { class: "hint", text: "A link to your references from past deals, starting with https://. Shown on your profile." }),
      h("div", { class: "lpa-row", style: "margin-top:16px" }, save, saved));
    form.addEventListener("submit", function (ev) {
      ev.preventDefault(); saved.textContent = "";
      busy(save, api("/api/me", { method: "PATCH", body: { instagram: ig.value, refsUrl: refs.value, isPublic: pub.checked, bio: bio.value } }))
        .then(function (d) { ig.value = d.user.instagram; refs.value = d.user.refsUrl; bio.value = d.user.bio; countBio(); saved.textContent = "Saved."; return refreshMe(); })
        .then(function () { var p = root.querySelector("h1 + .muted"); if (p) whoLine(p); refreshCounts(); })
        .catch(function (e) { flash(form, e.message); });
    });
    frame.appendChild(h("h2", { text: "Profile" })); frame.appendChild(form);

    var blocked = h("div"); frame.appendChild(blocked);
    api("/api/blocks").then(function (d) {
      if (!d.items.length) return;
      blocked.appendChild(h("h2", { text: "Blocked accounts" }));
      blocked.appendChild(h("ul", { class: "lpa-list" }, d.items.map(function (u) {
        var b = h("button", { class: "lpa-btn ghost small", type: "button", text: "Unblock" });
        b.addEventListener("click", function () { busy(b, api("/api/blocks/" + encodeURIComponent(u.username), { method: "DELETE" })).then(route).catch(function (e) { flash(frame, e.message); }); });
        return h("li", null, h("span", { class: "who", text: u.username }), b);
      })));
    }).catch(function () {});

    var out = h("button", { class: "lpa-btn ghost", type: "button", text: "Sign out" });
    out.addEventListener("click", function () { busy(out, api("/api/logout", { method: "POST", body: {} })).then(function () { location.href = "/account/"; }); });
    var confirmBox = h("input", { class: "lpa-input", type: "text", placeholder: "Type your username to confirm", "aria-label": "Type your username to confirm", autocomplete: "off" });
    var del = h("button", { class: "lpa-btn danger", type: "button", text: "Delete my account" });
    del.addEventListener("click", function () {
      busy(del, api("/api/me", { method: "DELETE", body: { confirm: confirmBox.value.trim() } }))
        .then(function () { location.href = "/account/"; }).catch(function (e) { flash(frame, e.message); });
    });
    frame.appendChild(h("h2", { text: "Sign out" })); frame.appendChild(out);
    frame.appendChild(h("h2", { text: "Delete account" }));
    frame.appendChild(h("p", { class: "muted", text: "This permanently deletes your profile, lists, friends and chats. It cannot be undone." }));
    frame.appendChild(h("div", { class: "lpa-row" }, confirmBox, del));
  }

  // ---- reports (site keepers only) -------------------------------------------
  function viewReports(frame) {
    frame.appendChild(h("h2", { text: "Reports" }));
    api("/api/admin/reports").then(function (d) {
      if (!d.items.length) { frame.appendChild(h("p", { class: "muted", text: "No open reports." })); return; }
      d.items.forEach(function (r) {
        var box = h("div", { class: "note" },
          h("p", null, h("b", { text: (r.reporter || "deleted account") + " reported " + r.reported }), " · " + when(r.at)),
          h("p", { text: r.reason }));
        if (r.listing && r.listing.removed) box.appendChild(h("p", { class: "muted", text: "About a listing that has since been taken down." }));
        if (r.listing && !r.listing.removed) {
          var down = h("button", { class: "lpa-btn danger small", type: "button", text: "Take listing down" });
          down.addEventListener("click", function () {
            busy(down, api("/api/listings/" + r.listing.id, { method: "DELETE" })).then(route).catch(function (e) { flash(frame, e.message); });
          });
          box.appendChild(h("div", { class: "lpa-row" },
            h("a", { href: "/api/listings/" + r.listing.id + "/photo?v=" + r.listing.v, target: "_blank", rel: "noopener" },
              h("img", { class: "lpa-rphoto", src: "/api/listings/" + r.listing.id + "/photo?s=t&v=" + r.listing.v, alt: "The reported listing's photo" })),
            mini(r.listing.cardId, h("div", { class: "muted", text: "Listed for " + money(r.listing.price) })), down));
        }
        if (r.messages.length) {
          box.appendChild(h("div", { class: "lpa-chat" }, r.messages.map(function (m) {
            return m.kind === "connected" ? h("div", { class: "lpa-msg sys", text: "Connected about " + card(m.body).n })
              : h("div", { class: "lpa-msg" }, h("b", { text: (m.sender || "deleted") + ": " }), m.body, h("time", { text: when(m.at) }));
          })));
        }
        frame.appendChild(box);
      });
    }).catch(function (e) { flash(frame, e.message); });
  }

  start();
})();
