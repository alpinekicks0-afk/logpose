// End-to-end checks for the accounts API, run against the local test server.
//
//   node tools/test_accounts.mjs
//
// Covers sign-up rules (captcha, age, terms, usernames), privacy (private
// accounts, friends, blocks), the looking-to-buy/collection match → chat request →
// chat flow, and the request checks that keep other sites from acting for you.

import assert from "node:assert/strict";
import { startServer } from "./dev_server.mjs";

const PORT = 8911;
const { server, env, origin } = await startServer(PORT);
let passed = 0;
const ok = (cond, label) => { assert.ok(cond, label); passed++; };
const eq = (a, b, label) => { assert.deepEqual(a, b, label); passed++; };

// A tiny browser: keeps cookies, follows redirects by hand.
class Client {
  constructor(name) { this.name = name; this.jar = new Map([["mock_user", name]]); }
  cookieHeader() { return [...this.jar].map(([k, v]) => `${k}=${v}`).join("; "); }
  absorb(res) {
    for (const c of res.headers.getSetCookie()) {
      const [kv, ...attrs] = c.split(";");
      const i = kv.indexOf("=");
      const k = kv.slice(0, i).trim(), v = kv.slice(i + 1).trim();
      if (attrs.some(a => /max-age=0/i.test(a)) || v === "") this.jar.delete(k); else this.jar.set(k, v);
    }
  }
  async raw(path, { method = "GET", body, headers = {} } = {}) {
    const h = { cookie: this.cookieHeader(), ...headers };
    if (body !== undefined) h["content-type"] = h["content-type"] || "application/json";
    const res = await fetch(path.startsWith("http") ? path : origin + path, {
      method, headers: h, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body), redirect: "manual" });
    this.absorb(res);
    return res;
  }
  async call(path, method = "GET", body) {
    const res = await this.raw(path, { method, body, headers: { "x-requested-with": "logpose" } });
    let data = {};
    try { data = await res.json(); } catch { /* empty */ }
    return { status: res.status, ...data };
  }
  async signIn(provider = "google") {
    let res = await this.raw(`/api/auth/${provider}/start`);
    for (let i = 0; i < 5 && res.status === 302; i++) res = await this.raw(res.headers.get("location"));
    return res;
  }
  async signUp(extra = {}) {
    await this.signIn(extra.provider);
    return this.call("/api/signup", "POST", { username: this.name, isPublic: true, adult: true, terms: true, captcha: "ok", ...extra, provider: undefined });
  }
}

const CARD_A = "luffy-st01-001-serial-2023", CARD_B = "borsalino-op02-114-2023", CARD_C = "kuzan-op02-096-2023";
const CARD_D = "nami-op15-108-regional-2627s2", CARD_E = "robin-op15-109-regional-2627s2", CARD_F = "luffy-op15-119-regional-2627s2";

try {
  // ---- signed out -------------------------------------------------------------
  const anon = new Client("nobody"); anon.jar.clear();
  eq((await anon.call("/api/config")).ready, true, "config says ready");
  eq((await anon.call("/api/me")).user, null, "signed-out /api/me has no user");
  eq((await anon.call("/api/wishlist")).status, 401, "wishlist needs sign-in");
  eq((await anon.call("/api/users/search?q=al")).status, 401, "search needs sign-in");
  eq((await anon.call("/api/users/alpine")).status, 401, "profiles need sign-in");

  // ---- sign-up rules -----------------------------------------------------------
  const alice = new Client("alice");
  await alice.signIn();
  eq((await alice.call("/api/me")).signupPending, true, "first sign-in waits for sign-up");
  ok(!alice.jar.has("lp_s"), "no session before sign-up is finished");
  const base = { username: "alice", isPublic: true, adult: true, terms: true, captcha: "ok" };
  eq((await alice.call("/api/signup", "POST", { ...base, captcha: "" })).error, "captcha", "captcha is required");
  eq((await alice.call("/api/signup", "POST", { ...base, captcha: "wrong" })).error, "captcha", "a failed captcha is refused");
  eq((await alice.call("/api/signup", "POST", { ...base, adult: false })).error, "adult", "must confirm 18+");
  eq((await alice.call("/api/signup", "POST", { ...base, terms: false })).error, "terms", "must accept terms");
  eq((await alice.call("/api/signup", "POST", { ...base, username: "a b" })).error, "bad_username", "bad username refused");
  eq((await alice.call("/api/signup", "POST", { ...base, username: "admin" })).error, "bad_username", "reserved username refused");
  eq((await alice.call("/api/me")).user, null, "failed attempts created no account");
  eq((await alice.call("/api/signup", "POST", base)).ok, true, "sign-up succeeds");
  ok(alice.jar.has("lp_s") && alice.jar.get("lp_in") === "1", "session + marker cookies set");
  const me = await alice.call("/api/me");
  eq([me.user.username, me.user.isPublic, me.user.isAdmin], ["alice", true, false], "profile after sign-up");

  // The same Google identity signs straight in next time; a different one cannot take the name.
  const alice2 = new Client("alice");
  await alice2.signIn();
  eq((await alice2.call("/api/me")).user.username, "alice", "returning sign-in needs no second sign-up");
  const thief = new Client("mallory");
  await thief.signIn();
  eq((await thief.call("/api/signup", "POST", { ...base, username: "ALICE" })).error, "username_taken", "usernames are unique, ignoring case");
  // Same person name on Discord is a different identity.
  const dAlice = new Client("alice");
  await dAlice.signIn("discord");
  eq((await dAlice.call("/api/me")).signupPending, true, "discord identity is separate from google");

  // ---- request forgery checks ----------------------------------------------------
  let res = await alice.raw("/api/wishlist/" + CARD_A, { method: "PUT" });
  eq(res.status, 403, "write without the custom header is refused");
  res = await alice.raw("/api/wishlist/" + CARD_A, { method: "PUT", headers: { "x-requested-with": "logpose", origin: "https://evil.example" } });
  eq(res.status, 403, "write from another origin is refused");
  res = await alice.raw("/api/logout", { method: "POST", body: "{}", headers: { "content-type": "text/plain", origin: "https://evil.example" } });
  eq(res.status, 403, "cross-site form post cannot sign you out");
  eq((await alice.call("/api/wishlist")).items.length, 0, "nothing was written by refused requests");
  // A sign-in callback with a made-up state does nothing.
  const forged = new Client("eve");
  res = await forged.raw("/api/auth/google/callback?code=mock-alice&state=guess");
  ok(res.headers.get("location").includes("signin=failed") && !forged.jar.has("lp_s") && !forged.jar.has("lp_signup"), "forged sign-in callback is rejected");
  // The return address after sign-in cannot point off-site.
  res = await new Client("x").raw("/api/auth/google/start?next=https://evil.example/");
  ok(!decodeURIComponent(res.headers.getSetCookie().join("")).includes("evil.example"), "off-site return address is dropped");

  // ---- profile fields --------------------------------------------------------------
  let r = await alice.call("/api/me", "PATCH", { instagram: "https://www.instagram.com/alpine.cards/", refsUrl: "https://example.com/refs?id=1" });
  eq([r.user.instagram, r.user.refsUrl], ["alpine.cards", "https://example.com/refs?id=1"], "instagram + refs saved");
  eq((await alice.call("/api/me", "PATCH", { refsUrl: "javascript:alert(1)" })).error, "bad_refs", "script links refused");
  eq((await alice.call("/api/me", "PATCH", { refsUrl: "http://example.com/" })).error, "bad_refs", "non-https links refused");
  eq((await alice.call("/api/me", "PATCH", { instagram: "<b>x</b>" })).error, "bad_instagram", "bad instagram refused");
  eq((await alice.call("/api/me")).user.instagram, "alpine.cards", "bad edits changed nothing");

  // ---- wishlist + collection ------------------------------------------------------------
  eq((await alice.call("/api/wishlist/not-a-card", "PUT")).error, "unknown_card", "unknown card refused");
  eq((await alice.call("/api/collection", "POST", { cardId: CARD_A, grader: "psa", grade: "11" })).error, "bad_grade", "PSA 11 refused");
  eq((await alice.call("/api/collection", "POST", { cardId: CARD_A, grader: "psa", grade: "9.5" })).error, "bad_grade", "PSA half grade refused");
  eq((await alice.call("/api/collection", "POST", { cardId: CARD_A, grader: "cgc", grade: "10" })).error, "bad_grade", "other graders refused");
  for (const [grader, grade] of [["raw", ""], ["psa", "10"], ["psa", "1"], ["bgs", "BL"], ["bgs", "9.5"], ["bgs", "10"], ["bgs", "1"]]) {
    eq((await alice.call("/api/collection", "POST", { cardId: CARD_A, grader, grade })).ok, true, `grade ${grader} ${grade} accepted`);
  }
  let col = (await alice.call("/api/collection")).items;
  eq(col.length, 7, "seven copies listed");
  eq((await alice.call("/api/collection/" + col[0].id, "PATCH", { grader: "psa", grade: "8" })).ok, true, "grade can be changed");
  eq((await alice.call("/api/card-status?card=" + CARD_A)).owned.length, 7, "card status shows owned copies");

  // ---- matching: a public wishlist meets a public collection ----------------------------
  const bob = new Client("bob");
  eq((await bob.signUp()).ok, true, "bob signs up (public)");
  eq((await bob.call("/api/collection/" + col[0].id, "PATCH", { grader: "raw", grade: "" })).status, 404, "cannot edit someone else's collection entry");
  eq((await bob.call("/api/collection/" + col[0].id, "DELETE")).status, 404, "cannot delete someone else's collection entry");
  eq((await bob.call("/api/buying/" + CARD_A, "PUT")).ok, true, "bob is looking to buy a card alice owns");
  let aReq = (await alice.call("/api/requests")).items, bReq = (await bob.call("/api/requests")).items;
  eq([aReq.length, bReq.length], [1, 1], "both get exactly one chat request (7 copies, one request)");
  eq([aReq[0].cardId, aReq[0].role, aReq[0].other], [CARD_A, "owner", "bob"], "owner sees the card and who wants it");
  eq([bReq[0].cardId, bReq[0].role, bReq[0].other], [CARD_A, "buyer", "alice"], "the buyer sees the card and the public owner");
  eq([(await alice.call("/api/me")).counts.requests, (await bob.call("/api/me")).counts.requests], [1, 1], "both are notified");
  eq((await alice.call("/api/chats")).items.length, 0, "no chat before both accept");

  // A stranger cannot answer or see someone else's request.
  const carol = new Client("carol");
  await carol.signUp();
  eq((await carol.call("/api/requests/" + aReq[0].id, "POST", { action: "accept" })).status, 404, "outsider cannot answer a request");
  eq((await carol.call("/api/requests")).items.length, 0, "outsider sees no requests");

  // One accept is not enough.
  r = await bob.call("/api/requests/" + bReq[0].id, "POST", { action: "accept" });
  eq(r.connected, false, "one accept does not open a chat");
  eq((await bob.call("/api/chats")).items.length, 0, "still no chat");
  eq((await bob.call("/api/me")).counts.requests, 0, "bob's count clears after answering");
  r = await alice.call("/api/requests/" + aReq[0].id, "POST", { action: "accept" });
  ok(r.connected === true && r.chatId > 0, "second accept opens the chat");
  const chatId = r.chatId;
  eq((await alice.call("/api/requests")).items[0].connected, true, "the request shows as connected");

  // ---- chat -------------------------------------------------------------------------------
  let msgs = await bob.call(`/api/chats/${chatId}/messages`);
  eq([msgs.other, msgs.messages.length, msgs.messages[0].kind, msgs.messages[0].body], ["alice", 1, "connected", CARD_A], "chat opens with the card it is about");
  eq((await bob.call(`/api/chats/${chatId}/messages`, "POST", { body: "  Hi, is the PSA 10 available?  " })).ok, true, "bob sends a message");
  eq((await alice.call("/api/me")).counts.unread, 2, "alice has two unread: the 'connected' notice and bob's message");
  msgs = await alice.call(`/api/chats/${chatId}/messages?after=${msgs.messages[0].id}`);
  eq([msgs.messages.length, msgs.messages[0].body, msgs.messages[0].mine], [1, "Hi, is the PSA 10 available?", false], "alice reads it (trimmed)");
  eq((await alice.call("/api/me")).counts.unread, 0, "reading clears unread");
  eq((await bob.call(`/api/chats/${chatId}/messages`, "POST", { body: "" })).error, "empty", "empty message refused");
  eq((await bob.call(`/api/chats/${chatId}/messages`, "POST", { body: "x".repeat(1001) })).error, "too_long", "overlong message refused");
  eq((await carol.call(`/api/chats/${chatId}/messages`)).status, 404, "outsider cannot read the chat");
  eq((await carol.call(`/api/chats/${chatId}/messages`, "POST", { body: "hello" })).status, 404, "outsider cannot post in the chat");
  eq((await anon.call(`/api/chats/${chatId}/messages`)).status, 401, "signed-out cannot read the chat");
  // HTML in a message is stored and returned as plain text (the page shows it with textContent).
  await alice.call(`/api/chats/${chatId}/messages`, "POST", { body: "<img src=x onerror=alert(1)>" });
  msgs = await bob.call(`/api/chats/${chatId}/messages`);
  eq(msgs.messages.at(-1).body, "<img src=x onerror=alert(1)>", "message text is returned verbatim as JSON");

  // A second card between the same two people reuses the one chat.
  await alice.call("/api/collection", "POST", { cardId: CARD_C, grader: "bgs", grade: "BL" });
  await bob.call("/api/buying/" + CARD_C, "PUT");
  const second = (await bob.call("/api/requests")).items.find(x => x.cardId === CARD_C);
  await bob.call("/api/requests/" + second.id, "POST", { action: "accept" });
  r = await alice.call("/api/requests/" + second.id, "POST", { action: "accept" });
  eq(r.chatId, chatId, "same pair, same chat");
  eq((await alice.call("/api/chats")).items.length, 1, "still one chat between them");
  msgs = await alice.call(`/api/chats/${chatId}/messages`);
  eq(msgs.messages.at(-1).body, CARD_C, "the chat notes the second card");

  // ---- declining -------------------------------------------------------------------------------
  const dave = new Client("dave");
  await dave.signUp();
  await dave.call("/api/buying/" + CARD_A, "PUT");
  const dReq = (await dave.call("/api/requests")).items[0];
  eq(dReq.other, "alice", "dave has a request about alice's card");
  eq((await alice.call("/api/requests/" + dReq.id, "POST", { action: "decline" })).connected, false, "alice declines");
  eq((await dave.call("/api/requests")).items.length, 0, "a declined request disappears for the other side");
  eq((await dave.call("/api/requests/" + dReq.id, "POST", { action: "accept" })).status, 404, "a declined request cannot be accepted");
  eq((await dave.call("/api/chats")).items.length, 0, "no chat after a decline");

  // ---- profiles, privacy and search ----------------------------------------------------------------
  // bob goes private. A private account gets no chat requests with people who are not friends.
  eq((await bob.call("/api/me", "PATCH", { isPublic: false })).user.isPublic, false, "bob goes private");
  eq((await bob.call("/api/chats")).items.length, 1, "going private keeps chats that were already open");
  eq((await bob.call("/api/collection", "POST", { cardId: CARD_B, grader: "raw" })).ok, true, "private bob owns card B");
  eq((await alice.call("/api/buying/" + CARD_B, "PUT")).ok, true, "alice is looking to buy card B");
  eq((await alice.call("/api/requests")).items.filter(x => x.cardId === CARD_B).length, 0, "no request about a private stranger's card");
  eq((await bob.call("/api/requests")).items.filter(x => x.cardId === CARD_B).length, 0, "and the private owner is not asked either");
  eq((await carol.call("/api/users/search?q=al")).items.map(u => u.username), ["alice"], "public profile is found");
  eq((await carol.call("/api/users/search?q=bo")).items.length, 0, "private profile is not found");
  eq((await carol.call("/api/users/search?q=%25")).items.length, 0, "wildcards do not list everyone");
  eq((await carol.call("/api/users/search?q=__")).items.length, 0, "underscore is not a wildcard");
  let prof = await carol.call("/api/users/alice");
  eq([prof.username, prof.collection.length, prof.instagram, prof.relation], ["alice", 8, "alpine.cards", "none"], "public profile shows lists and links");
  eq((await carol.call("/api/users/bob")).status, 404, "private profile is hidden from strangers");
  eq((await carol.call("/api/friends", "POST", { username: "bob" })).status, 404, "cannot friend a private account from outside");
  // Friends see a private account.
  eq((await bob.call("/api/friends", "POST", { username: "carol" })).relation, "requested", "private bob asks carol");
  prof = await carol.call("/api/users/bob");
  eq([prof.relation, prof.wishlist, prof.collection], ["invited", null, null], "invited person sees the name but not the lists");
  eq((await carol.call("/api/me")).counts.friendRequests, 1, "carol is notified of the friend request");
  eq((await carol.call("/api/friends/bob", "POST", { action: "accept" })).relation, "friends", "carol accepts");
  prof = await carol.call("/api/users/bob");
  eq([prof.relation, prof.buying.length, prof.collection.length], ["friends", 2, 1], "friends see a private account's lists");
  eq((await bob.call("/api/friends/bob", "POST", { action: "accept" })).status, 404, "cannot friend yourself");
  eq((await alice.call("/api/friends", "POST", { username: "carol" })).relation, "requested", "alice asks carol");
  eq((await alice.call("/api/friends/carol", "POST", { action: "accept" })).error, "bad_action", "cannot accept your own request");
  eq((await carol.call("/api/friends", "POST", { username: "alice" })).relation, "friends", "asking back accepts");
  r = await carol.call("/api/friends");
  eq(r.friends.map(f => f.username), ["alice", "bob"], "friends list");
  eq((await carol.call("/api/friends/alice", "POST", { action: "remove" })).relation, "none", "unfriend");
  eq((await carol.call("/api/friends")).friends.map(f => f.username), ["bob"], "friend removed");

  // Going private withdraws open requests and hides the profile.
  const erin = new Client("erin");
  await erin.signUp();
  await erin.call("/api/collection", "POST", { cardId: CARD_B, grader: "psa", grade: "10" });
  eq((await alice.call("/api/requests")).items.filter(x => x.cardId === CARD_B).length, 1, "new public owner triggers a request for an existing wish");
  await erin.call("/api/me", "PATCH", { isPublic: false });
  eq((await alice.call("/api/requests")).items.filter(x => x.cardId === CARD_B).length, 0, "going private withdraws the request");
  eq((await alice.call("/api/users/erin")).status, 404, "and hides the profile");
  await erin.call("/api/me", "PATCH", { isPublic: true });
  eq((await alice.call("/api/requests")).items.filter(x => x.cardId === CARD_B).length, 1, "going public offers it again");

  // ---- blocks ---------------------------------------------------------------------------------------
  await bob.call("/api/me", "PATCH", { isPublic: true });
  eq((await alice.call("/api/requests")).items.filter(x => x.cardId === CARD_B && x.other === "bob").length, 1, "bob going public opens the request about his card B");
  eq((await bob.call("/api/blocks", "POST", { username: "alice" })).ok, true, "bob blocks alice");
  eq((await alice.call(`/api/chats/${chatId}/messages`, "POST", { body: "hello?" })).error, "blocked", "blocked: alice cannot message");
  eq((await bob.call(`/api/chats/${chatId}/messages`, "POST", { body: "hello?" })).error, "blocked", "blocked: bob cannot message either");
  eq((await bob.call("/api/users/alice")).status, 404, "blocked profiles are hidden both ways");
  eq((await alice.call("/api/users/search?q=bo")).items.length, 0, "blocked accounts are not found");
  eq((await alice.call("/api/friends", "POST", { username: "bob" })).status, 404, "blocked accounts cannot be friended");
  await alice.call("/api/collection", "POST", { cardId: CARD_B, grader: "raw" });
  await bob.call("/api/buying/" + CARD_B, "PUT");
  const between = env.DB._raw.prepare(
    `SELECT COUNT(*) n FROM matches m JOIN users w ON w.id = m.wisher_id JOIN users o ON o.id = m.owner_id
      WHERE w.username = 'bob' AND o.username = 'alice' AND m.card_id = ?`).get(CARD_B);
  eq(Number(between.n), 0, "no new requests are created between blocked accounts");
  eq((await bob.call("/api/requests")).items.filter(x => x.cardId === CARD_B).map(x => x.other), ["erin"], "requests with other public owners still arrive");
  eq((await bob.call("/api/blocks")).items.map(u => u.username), ["alice"], "block list");
  eq((await bob.call("/api/blocks/alice", "DELETE")).ok, true, "unblock");
  eq((await alice.call(`/api/chats/${chatId}/messages`, "POST", { body: "back" })).ok, true, "messages work again after unblock");

  // ---- reports ---------------------------------------------------------------------------------------
  eq((await bob.call("/api/reports", "POST", { username: "alice", reason: "no" })).error, "reason", "a report needs a reason");
  eq((await carol.call("/api/reports", "POST", { username: "alice", reason: "spam messages", chatId })).status, 404, "cannot attach a chat you are not in");
  eq((await bob.call("/api/reports", "POST", { username: "alice", reason: "Asked me to pay outside.", chatId })).ok, true, "report with chat");
  eq((await bob.call("/api/admin/reports")).status, 404, "ordinary members cannot read reports");
  const admin = new Client("alpine");
  await admin.signUp();
  eq((await admin.call("/api/me")).user.isAdmin, true, "site keeper is recognised");
  r = await admin.call("/api/admin/reports");
  eq([r.items.length, r.items[0].reporter, r.items[0].reported, r.items[0].messages.length > 0], [1, "bob", "alice", true], "keeper reads the report and its chat");

  // ---- sign out + delete ---------------------------------------------------------------------------------
  const tokenBefore = alice2.jar.get("lp_s");
  eq((await alice2.call("/api/logout", "POST", {})).ok, true, "sign out");
  ok(!alice2.jar.has("lp_s") && !alice2.jar.has("lp_in"), "cookies cleared on sign out");
  const stale = new Client("alice"); stale.jar.set("lp_s", tokenBefore);
  eq((await stale.call("/api/me")).user, null, "a signed-out session token no longer works");
  eq((await alice.call("/api/me")).user.username, "alice", "other sessions stay signed in");

  eq((await bob.call("/api/me", "DELETE", { confirm: "nope" })).error, "confirm", "delete needs the username typed");
  eq((await bob.call("/api/me", "DELETE", { confirm: "bob" })).ok, true, "bob deletes his account");
  eq((await bob.call("/api/me")).user, null, "deleted account is signed out");
  eq((await alice.call("/api/chats")).items.length, 0, "the chat is gone for the other person too");
  eq((await carol.call("/api/friends")).friends.length, 0, "friendship removed");
  eq((await alice.call("/api/requests")).items.filter(x => x.other === "bob").length, 0, "requests removed");
  const left = env.DB._raw.prepare(
    `SELECT (SELECT COUNT(*) FROM users WHERE username='bob') + (SELECT COUNT(*) FROM identities WHERE provider_id='g-bob')
          + (SELECT COUNT(*) FROM messages WHERE body LIKE '%PSA 10 available%') n`).get();
  eq(Number(left.n), 0, "no rows about the deleted account remain");
  eq((await admin.call("/api/admin/reports")).items[0].reporter, null, "the report is kept without the deleted account's name");
  // The name is free again and the same Google identity starts from scratch.
  const bob2 = new Client("bob");
  eq((await bob2.signUp()).ok, true, "a deleted identity can sign up again");
  eq((await bob2.call("/api/wishlist")).items.length, 0, "and starts empty");

  // ---- private accounts only get chat requests with friends ----------------------------------------------------
  const paula = new Client("paula"), quinn = new Client("quinn");
  await paula.signUp({ isPublic: false });
  await quinn.signUp();
  const reqs = async who => (await who.call("/api/requests")).items;
  const shape = items => items.map(x => [x.cardId, x.role, x.other, x.connected]).sort();
  await quinn.call("/api/collection", "POST", { cardId: CARD_D, grader: "psa", grade: "9" });
  await paula.call("/api/buying/" + CARD_D, "PUT");
  eq([(await reqs(paula)).length, (await reqs(quinn)).length], [0, 0], "private buyer + public stranger who owns the card: no request for either");
  await paula.call("/api/collection", "POST", { cardId: CARD_E, grader: "raw" });
  await quinn.call("/api/buying/" + CARD_E, "PUT");
  eq([(await reqs(paula)).length, (await reqs(quinn)).length], [0, 0], "private owner + public stranger who wants the card: no request for either");
  eq((await paula.call("/api/friends", "POST", { username: "quinn" })).relation, "requested", "private paula asks quinn to be friends");
  eq([(await reqs(paula)).length, (await reqs(quinn)).length], [0, 0], "a friend request that is not accepted yet changes nothing");
  eq((await quinn.call("/api/friends/paula", "POST", { action: "accept" })).relation, "friends", "quinn accepts");
  eq(shape(await reqs(paula)), [[CARD_D, "buyer", "quinn", false], [CARD_E, "owner", "quinn", false]], "once friends, paula gets both requests");
  eq(shape(await reqs(quinn)), [[CARD_D, "owner", "paula", false], [CARD_E, "buyer", "paula", false]], "and so does quinn");
  eq([(await paula.call("/api/me")).counts.requests, (await quinn.call("/api/me")).counts.requests], [2, 2], "both are notified");
  await quinn.call("/api/collection", "POST", { cardId: CARD_F, grader: "bgs", grade: "9.5" });
  await paula.call("/api/buying/" + CARD_F, "PUT");
  eq((await reqs(paula)).filter(x => x.cardId === CARD_F).length, 1, "new cards added while friends also raise a request");
  // one becomes a chat, one is declined, one stays open
  const pick = async (who, card) => (await reqs(who)).find(x => x.cardId === card).id;
  await paula.call("/api/requests/" + await pick(paula, CARD_D), "POST", { action: "accept" });
  r = await quinn.call("/api/requests/" + await pick(quinn, CARD_D), "POST", { action: "accept" });
  ok(r.connected === true, "friends connect about card D");
  const pqChat = r.chatId;
  await paula.call("/api/requests/" + await pick(paula, CARD_E), "POST", { action: "decline" });
  const openF = await pick(quinn, CARD_F);
  // the friendship ends: the open request goes, the chat stays
  eq((await quinn.call("/api/friends/paula", "POST", { action: "remove" })).relation, "none", "quinn removes paula as a friend");
  eq(shape(await reqs(paula)), [[CARD_D, "buyer", "quinn", true]], "open requests are withdrawn when the friendship ends; the chat they opened stays");
  eq((await quinn.call("/api/requests/" + openF, "POST", { action: "accept" })).status, 404, "a withdrawn request cannot be accepted");
  eq((await paula.call(`/api/chats/${pqChat}/messages`, "POST", { body: "still here" })).ok, true, "the existing chat still works");
  eq((await quinn.call("/api/users/paula")).status, 404, "and paula's private profile is hidden again");
  // paula goes public: public + public may match again, but her earlier "no" stands
  await paula.call("/api/me", "PATCH", { isPublic: true });
  eq(shape(await reqs(quinn)), [[CARD_F, "owner", "paula", false], [CARD_D, "owner", "paula", true]], "going public reopens the open request; the declined one stays closed");
  await paula.call("/api/me", "PATCH", { isPublic: false });
  eq(shape(await reqs(quinn)), [[CARD_D, "owner", "paula", true]], "going private withdraws it again");
  eq([(await paula.call("/api/me")).counts.requests, (await quinn.call("/api/me")).counts.requests], [0, 0], "nothing is left waiting");

  // ---- rate limits ------------------------------------------------------------------------------------------
  const fast = new Client("speedy");
  await fast.signUp();
  await fast.call("/api/buying/" + CARD_A, "PUT");
  const fr = (await fast.call("/api/requests")).items[0];
  await fast.call("/api/requests/" + fr.id, "POST", { action: "accept" });
  r = await alice.call("/api/requests/" + fr.id, "POST", { action: "accept" });
  let last;
  for (let i = 0; i < 22; i++) last = await fast.call(`/api/chats/${r.chatId}/messages`, "POST", { body: "msg " + i });
  eq(last.status, 429, "message flood is slowed down");

  // ---- nothing personal is stored -------------------------------------------------------------------------------
  const cols = env.DB._raw.prepare(`SELECT name FROM pragma_table_info('users')`).all().map(x => x.name).sort();
  eq(cols, ["beta_tester", "bio", "created_at", "id", "instagram", "is_public", "refs_url", "stacking", "username"], "users table holds no email, name or IP");
  const sess = env.DB._raw.prepare(`SELECT token_hash FROM sessions`).all().map(x => x.token_hash);
  ok(!sess.includes(alice.jar.get("lp_s")), "session tokens are stored hashed, not as issued");

  // ---- wishlist vs looking to buy --------------------------------------------------------------------------------
  // Only the Looking to buy list raises chat requests. The wishlist is just a list on the profile.
  const wendy = new Client("wendy");
  await wendy.signUp();
  const aliceOpen = async () => (await alice.call("/api/requests")).items.filter(x => x.other === "wendy").length;
  eq((await wendy.call("/api/wishlist/" + CARD_A, "PUT")).ok, true, "wendy puts a card alice owns on her wishlist");
  eq([(await wendy.call("/api/requests")).items.length, await aliceOpen()], [0, 0], "a wishlist card raises no chat request for either side");
  eq((await wendy.call("/api/card-status?card=" + CARD_A)).wished, true, "the card shows as wished for");
  eq((await wendy.call("/api/card-status?card=" + CARD_A)).buying, false, "and not as looking to buy");
  eq((await wendy.call("/api/buying/" + CARD_A, "PUT")).ok, true, "wendy adds the same card to Looking to buy");
  eq([(await wendy.call("/api/requests")).items.map(x => [x.cardId, x.role, x.other]), await aliceOpen()],
    [[[CARD_A, "buyer", "alice"]], 1], "Looking to buy raises the chat request for both");
  eq((await wendy.call("/api/buying")).items.map(x => x.cardId), [CARD_A], "the Looking to buy list holds the card");
  eq((await carol.call("/api/users/wendy")).buying, [CARD_A], "other members see the Looking to buy list on the profile");
  eq((await wendy.call("/api/wishlist/" + CARD_A, "DELETE")).ok, true, "taking the card off the wishlist");
  eq(await aliceOpen(), 1, "does not withdraw the request");
  eq((await wendy.call("/api/buying/" + CARD_A, "DELETE")).ok, true, "taking it off Looking to buy");
  eq([(await wendy.call("/api/requests")).items.length, await aliceOpen()], [0, 0], "withdraws the request for both");
  eq((await wendy.call("/api/buying/not-a-card", "PUT")).error, "unknown_card", "unknown cards are refused there too");
  eq((await anon.call("/api/buying")).status, 401, "Looking to buy needs sign-in");
  for (const c of [CARD_D, CARD_E, CARD_F]) await wendy.call("/api/buying/" + c, "PUT");
  eq((await wendy.call("/api/order/buying", "PUT", { cardIds: [CARD_D, CARD_F, CARD_E] })).ok, true, "a Looking to buy order is saved");
  eq((await wendy.call("/api/buying")).items.map(x => x.cardId), [CARD_D, CARD_F, CARD_E], "and comes back in that order");
  // an owner adding a card later is matched against Looking to buy lists, not wishlists
  const xander = new Client("xander");
  await xander.signUp();
  await wendy.call("/api/wishlist/" + CARD_B, "PUT");
  await xander.call("/api/collection", "POST", { cardId: CARD_B, grader: "raw" });
  await xander.call("/api/collection", "POST", { cardId: CARD_D, grader: "raw" });
  eq((await xander.call("/api/requests")).items.filter(x => x.other === "wendy").map(x => x.cardId), [CARD_D],
    "a new owner is matched with people looking to buy the card, not people who only wish for it");

  // ---- arranging lists ------------------------------------------------------------------------------------------------
  const orla = new Client("orla");
  await orla.signUp();
  const col2 = async () => (await orla.call("/api/collection")).items;
  const wish2 = async () => (await orla.call("/api/wishlist")).items.map(x => x.cardId);
  for (const c of [CARD_D, CARD_E, CARD_F]) await orla.call("/api/collection", "POST", { cardId: c, grader: "raw" });
  eq((await col2()).map(x => x.cardId), [CARD_F, CARD_E, CARD_D], "a collection starts newest first");
  let ids = (await col2()).map(x => x.id);                       // [F, E, D]
  eq((await orla.call("/api/order/collection", "PUT", { ids: [ids[2], ids[0], ids[1]] })).ok, true, "a new order is saved");
  eq((await col2()).map(x => x.cardId), [CARD_D, CARD_F, CARD_E], "and the collection comes back in that order");
  eq((await carol.call("/api/users/orla")).collection.map(x => x.cardId), [CARD_D, CARD_F, CARD_E], "other members see the same order");
  await orla.call("/api/collection", "POST", { cardId: CARD_A, grader: "psa", grade: "10" });
  eq((await col2()).map(x => x.cardId), [CARD_A, CARD_D, CARD_F, CARD_E], "a card added later goes to the front");
  ids = (await col2()).map(x => x.id);
  eq((await orla.call("/api/order/collection", "PUT", { ids: [ids[3], ids[2]] })).ok, true, "a partial order is accepted");
  eq((await col2()).map(x => x.cardId).slice(-2).sort(), [CARD_D, CARD_F].sort(), "cards left out of an order are not lost");
  eq((await col2()).length, 4, "nothing is added or removed by reordering");
  const aliceIds = (await alice.call("/api/collection")).items.map(x => x.id);
  const aliceBefore = (await alice.call("/api/collection")).items.map(x => x.id);
  await orla.call("/api/order/collection", "PUT", { ids: aliceIds.slice().reverse() });
  eq((await alice.call("/api/collection")).items.map(x => x.id), aliceBefore, "nobody can rearrange someone else's collection");
  eq((await orla.call("/api/order/collection", "PUT", { ids: "nope" })).error, "bad_order", "a malformed order is refused");
  eq((await orla.call("/api/order/collection", "PUT", { ids: [1.5, -2] })).error, "bad_order", "non-id values are refused");
  eq((await orla.call("/api/order/elsewhere", "PUT", { ids: [] })).status, 404, "only wishlist and collection can be ordered");
  eq((await anon.call("/api/order/collection", "PUT", { ids: [] })).status, 401, "ordering needs sign-in");
  for (const c of [CARD_A, CARD_B, CARD_C]) await orla.call("/api/wishlist/" + c, "PUT");
  eq(await wish2(), [CARD_C, CARD_B, CARD_A], "a wishlist starts newest first");
  eq((await orla.call("/api/order/wishlist", "PUT", { cardIds: [CARD_A, CARD_C, CARD_B] })).ok, true, "a wishlist order is saved");
  eq(await wish2(), [CARD_A, CARD_C, CARD_B], "and the wishlist comes back in that order");
  eq((await carol.call("/api/users/orla")).wishlist, [CARD_A, CARD_C, CARD_B], "other members see the wishlist in that order");
  eq((await orla.call("/api/order/wishlist", "PUT", { cardIds: ["<script>"] })).error, "bad_order", "bad card ids are refused");
  await orla.call("/api/wishlist/" + CARD_D, "PUT");
  eq(await wish2(), [CARD_D, CARD_A, CARD_C, CARD_B], "a card wished for later goes to the front");

  // ---- beta tester badge ---------------------------------------------------------------------------------------------
  eq((await alice.call("/api/me")).user.betaTester, true, "accounts made while the beta is open are beta testers");
  eq((await carol.call("/api/users/alice")).betaTester, true, "the badge shows on the profile");
  eq((await carol.call("/api/users/search?q=al")).items[0].betaTester, true, "and in search results");
  env.BETA_OPEN = "false";                                   // launch day
  const late = new Client("latecomer");
  eq((await late.signUp()).ok, true, "someone joins after launch");
  eq((await late.call("/api/me")).user.betaTester, false, "accounts made after launch get no badge");
  eq((await alice.call("/api/me")).user.betaTester, true, "badges given before launch stay");
  eq((await alice.call("/api/me", "PATCH", { isPublic: true, instagram: "alpine.cards" })).user.betaTester, true, "editing a profile keeps the badge");
  eq((await late.call("/api/me", "PATCH", { betaTester: true })).user.betaTester, false, "nobody can give themselves the badge");
  delete env.BETA_OPEN;
  const later = new Client("evenlater");
  await later.signUp();
  eq((await later.call("/api/me")).user.betaTester, false, "with the switch missing altogether, no badge is given");
  env.BETA_OPEN = "true";

  // ---- listings + marketplace ---------------------------------------------------------------------------------------
  const jpeg = n => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(n, 7)]).toString("base64");
  const PHOTO = jpeg(3000), THUMB = jpeg(400);
  const seller = new Client("seller"), shopper = new Client("shopper"), hermit = new Client("hermit"), walker = new Client("walker");
  await seller.signUp(); await shopper.signUp(); await walker.signUp();
  await hermit.signUp({ isPublic: false });
  const sOwned = (await seller.call("/api/collection", "POST", { cardId: CARD_A, grader: "psa", grade: "10" })).item.id;
  const good = { collectionId: sOwned, price: "1,250.50", trades: true, photo: PHOTO, thumb: THUMB };
  eq((await anon.call("/api/listings", "POST", good)).status, 401, "listing a card needs sign-in");
  eq((await shopper.call("/api/listings", "POST", good)).status, 404, "you can only list a card from your own collection");
  eq((await seller.call("/api/listings", "POST", { ...good, photo: undefined })).error, "photo", "a listing needs a photo");
  eq((await seller.call("/api/listings", "POST", { ...good, photo: "data:image/png;base64,iVBORw0KGgo" + "A".repeat(300) })).error, "photo", "the photo must be a JPEG");
  eq((await seller.call("/api/listings", "POST", { ...good, photo: "/9j/<script>" + "A".repeat(300) })).error, "photo", "and nothing but image data");
  eq((await seller.call("/api/listings", "POST", { ...good, photo: jpeg(400000) })).status, 413, "an oversized photo is refused");
  eq((await seller.call("/api/listings", "POST", { ...good, price: "" })).error, "bad_price", "a listing needs a price");
  eq((await seller.call("/api/listings", "POST", { ...good, price: "0.50" })).error, "bad_price", "of at least a dollar");
  eq((await seller.call("/api/listings", "POST", { ...good, price: "12abc" })).error, "bad_price", "that is a number");
  eq((await seller.call("/api/listings", "POST", { ...good, trades: undefined })).error, "trades", "and the cash-or-trades choice");
  const made = await seller.call("/api/listings", "POST", good);
  eq(made.ok, true, "a card in your collection can be listed with a photo, a price and the trades choice");
  eq((await seller.call("/api/listings", "POST", good)).status, 409, "one listing per card in the collection");
  const mineNow = (await seller.call("/api/collection")).items.find(x => x.id === sOwned);
  eq([mineNow.listing.id, mineNow.listing.price, mineNow.listing.trades, mineNow.listing.v, mineNow.listing.at > 0], [made.id, 125050, true, 1, true], "the collection shows which cards are listed");

  // Anyone can see listings, signed in or not.
  const pub = await anon.call("/api/listings?card=" + CARD_A);
  eq(pub.items.length, 1, "a signed-out visitor sees the listing on the card");
  eq([pub.items[0].seller, pub.items[0].price, pub.items[0].trades, pub.items[0].grader, pub.items[0].grade, pub.items[0].state, pub.items[0].mine, pub.items[0].sellerLink],
    ["seller", 125050, true, "psa", "10", null, false, false], "with seller, price, trades and grade, and nothing personal to the visitor");
  eq(pub.viewer, null, "and no viewer");
  eq((await anon.call("/api/listings")).items.map(x => x.id), [made.id], "the marketplace lists every listing");
  eq((await anon.call("/api/listings?card=" + CARD_B)).items, [], "a card with no listings has none");
  const photoRes = await fetch(origin + `/api/listings/${made.id}/photo`);
  eq([photoRes.status, photoRes.headers.get("content-type"), photoRes.headers.get("x-content-type-options")], [200, "image/jpeg", "nosniff"], "the photo is served as a JPEG");
  eq(Buffer.from(await photoRes.arrayBuffer()).toString("base64"), PHOTO, "byte for byte what was uploaded");
  eq(Buffer.from(await (await fetch(origin + `/api/listings/${made.id}/photo?s=t`)).arrayBuffer()).toString("base64"), THUMB, "and so is the small version");
  eq((await fetch(origin + "/api/listings/999/photo")).status, 404, "a missing photo is a 404");
  eq((await anon.call(`/api/listings/${made.id}/interest`, "POST", {})).status, 401, "only signed-in members can send the seller a chat request");

  // Asking about a listing sends the seller a chat request; nothing opens until they accept.
  const sellerView = await seller.call("/api/listings?card=" + CARD_A);
  eq([sellerView.items[0].mine, sellerView.viewer.username, sellerView.viewer.owned.length], [true, "seller", 1], "the seller sees it as their own");
  eq((await seller.call(`/api/listings/${made.id}/interest`, "POST", {})).error, "own_listing", "and cannot ask about their own listing");
  const waitingBefore = (await seller.call("/api/me")).counts.requests;
  eq((await shopper.call(`/api/listings/${made.id}/interest`, "POST", {})).state, "sent", "a member asks about the listing");
  eq((await shopper.call("/api/listings?card=" + CARD_A)).items[0].state, "sent", "and sees that the request was sent");
  eq((await shopper.call("/api/chats")).items.length, 0, "no chat opens on asking");
  let sReq = (await seller.call("/api/requests")).items.find(r => r.other === "shopper");
  eq([sReq.role, sReq.mine, sReq.theirs, sReq.listing.price], ["owner", "pending", "accepted", 125050], "the seller gets a chat request about the listing to answer");
  eq((await seller.call("/api/me")).counts.requests, waitingBefore + 1, "counted as waiting for them");
  eq((await shopper.call("/api/requests")).items.find(r => r.other === "seller").mine, "accepted", "the buyer has nothing more to answer");
  eq((await shopper.call(`/api/listings/${made.id}/interest`, "DELETE")).ok, true, "the buyer can cancel before an answer");
  eq((await seller.call("/api/requests")).items.filter(r => r.other === "shopper").length, 0, "which withdraws the request");
  await shopper.call(`/api/listings/${made.id}/interest`, "POST", {});
  sReq = (await seller.call("/api/requests")).items.find(r => r.other === "shopper");
  const sAns = await seller.call("/api/requests/" + sReq.id, "POST", { action: "accept" });
  eq(sAns.connected, true, "when the seller accepts, the chat opens");
  eq((await shopper.call("/api/listings?card=" + CARD_A)).items[0].state, "chat", "and the listing now offers the buyer the chat");
  eq((await shopper.call(`/api/chats/${sAns.chatId}/messages`)).messages[0].kind, "connected", "the chat notes the card");

  // A private account can list. The listing shows its username; its profile stays hidden.
  const hOwned = (await hermit.call("/api/collection", "POST", { cardId: CARD_B, grader: "raw" })).item.id;
  const hMade = await hermit.call("/api/listings", "POST", { collectionId: hOwned, price: 80, trades: false, photo: PHOTO, thumb: THUMB });
  eq(hMade.ok, true, "a private account can list a card");
  const hSeen = (await walker.call("/api/listings?card=" + CARD_B)).items[0];
  eq([hSeen.seller, hSeen.sellerLink, hSeen.trades, hSeen.price], ["hermit", false, false, 8000], "its listing shows the username, with no profile to open");
  eq((await walker.call("/api/users/hermit")).status, 404, "and the profile itself stays hidden from non-friends");
  eq((await walker.call(`/api/listings/${hMade.id}/interest`, "POST", {})).state, "sent", "anyone signed in can ask a private seller about a listing");
  const hReq = (await hermit.call("/api/requests")).items;
  eq([hReq.length, hReq[0].other, hReq[0].otherVisible], [1, "walker", true], "the private seller gets that request");
  eq((await hermit.call("/api/me")).counts.requests, 1, "and it is counted");
  eq((await walker.call("/api/requests")).items[0].otherVisible, false, "the buyer is not offered the private seller's profile");
  await hermit.call("/api/me", "PATCH", { isPublic: false });
  eq((await hermit.call("/api/requests")).items.length, 1, "a request about a listing does not depend on the profile being public");
  eq((await hermit.call("/api/requests/" + hReq[0].id, "POST", { action: "decline" })).ok, true, "the seller can decline");
  eq((await walker.call(`/api/listings/${hMade.id}/interest`, "POST", {})).state, "sent", "asking again after a no changes nothing for the buyer");
  eq((await hermit.call("/api/requests")).items.length, 0, "and does not come back to the seller");
  eq((await hermit.call("/api/me")).counts.requests, 0, "or count as waiting");

  // Editing, blocks, reports and taking a listing down.
  eq((await shopper.call("/api/listings/" + made.id, "PATCH", { price: 5 })).status, 404, "only the seller can edit a listing");
  eq((await seller.call("/api/listings/" + made.id, "PATCH", { price: "999", trades: false })).ok, true, "the seller can change the price and the trades choice");
  eq((await seller.call("/api/listings/" + made.id, "PATCH", { photo: jpeg(2000), thumb: THUMB })).ok, true, "and replace the photo");
  const edited = (await anon.call("/api/listings?card=" + CARD_A)).items[0];
  eq([edited.price, edited.trades, edited.v], [99900, false, 2], "the changes show, and the photo address changes with the photo");
  eq((await walker.call("/api/reports", "POST", { username: "seller", reason: "Photo is not the card", listingId: made.id })).ok, true, "a listing can be reported");
  eq((await walker.call("/api/reports", "POST", { username: "hermit", reason: "Wrong listing id", listingId: made.id })).error, "bad_listing", "the report must name the listing's own seller");
  await walker.call("/api/blocks", "POST", { username: "seller" });
  eq((await walker.call("/api/listings?card=" + CARD_A)).items.length, 0, "blocked accounts do not see each other's listings");
  eq((await walker.call(`/api/listings/${made.id}/interest`, "POST", {})).status, 404, "or ask about them");
  eq((await shopper.call("/api/listings/" + made.id, "DELETE")).status, 404, "only the seller can take a listing down");

  const s2 = (await seller.call("/api/collection", "POST", { cardId: CARD_C, grader: "bgs", grade: "9.5" })).item.id;
  const made2 = await seller.call("/api/listings", "POST", { ...good, collectionId: s2, price: 40 });
  const tess = new Client("tess"); await tess.signUp();
  await tess.call(`/api/listings/${made2.id}/interest`, "POST", {});
  eq((await seller.call("/api/requests")).items.filter(r => r.other === "tess").length, 1, "a second buyer asks about another listing");
  eq((await seller.call("/api/listings/" + made2.id, "DELETE")).ok, true, "the seller takes that listing down");
  eq((await seller.call("/api/requests")).items.filter(r => r.other === "tess").length, 0, "and the unanswered request goes with it");
  eq((await fetch(origin + `/api/listings/${made2.id}/photo`)).status, 404, "so does its photo");
  eq((await seller.call("/api/collection")).items.find(x => x.id === s2).listing, null, "the card stays in the collection, no longer listed");
  eq((await seller.call("/api/collection/" + sOwned, "DELETE")).ok, true, "removing a listed card from the collection");
  eq((await anon.call("/api/listings")).items.map(x => x.seller), ["hermit"], "takes its listing down too");
  eq((await shopper.call("/api/chats")).items.length, 1, "while the chat it led to stays");
  eq(Number(env.DB._raw.prepare(`SELECT COUNT(*) n FROM listing_photos`).get().n), 1, "and no photo is left behind");

  // Stacking: a member's choice to show duplicate copies as one stack.
  eq((await seller.call("/api/me")).user.stacking, false, "stacking is off until a member switches it on");
  eq((await seller.call("/api/me", "PATCH", { stacking: true })).user.stacking, true, "a member can switch stacking on");
  eq((await seller.call("/api/me", "PATCH", { instagram: "" })).user.stacking, true, "other profile changes leave it alone");
  eq([(await seller.call("/api/me")).user.stacking, (await shopper.call("/api/users/seller")).stacking], [true, true], "it is remembered and shown with the profile");
  eq((await seller.call("/api/me", "PATCH", { stacking: false })).user.stacking, false, "and can be switched off again");

  // Alerts: a member is told when a card on their Looking to buy list is added to a collection or listed.
  const fan = new Client("fan"), holder = new Client("holder"), recluse = new Client("recluse");
  await fan.signUp(); await holder.signUp(); await recluse.signUp({ isPublic: false });
  await fan.call("/api/buying/" + CARD_D, "PUT");
  eq([(await fan.call("/api/alerts")).items.length, (await fan.call("/api/me")).counts.alerts], [0, 0], "no alerts to start with");
  const hCopy = (await holder.call("/api/collection", "POST", { cardId: CARD_D, grader: "raw" })).item.id;
  let al = (await fan.call("/api/alerts")).items;
  eq([al.length, al[0].kind, al[0].who, al[0].whoVisible, al[0].cardId, al[0].unseen], [1, "owned", "holder", true, CARD_D, true],
    "when a collector adds a card you are looking to buy, you are alerted");
  eq((await fan.call("/api/requests")).items.filter(r => r.other === "holder" && r.cardId === CARD_D).length, 1, "and the chat request is there for you both");
  eq((await fan.call("/api/me")).counts.alerts, 1, "the alert is counted as new");
  eq((await holder.call("/api/alerts")).items.length, 0, "the collector who added the card is not alerted");
  await holder.call("/api/collection", "POST", { cardId: CARD_D, grader: "psa", grade: "9" });
  eq((await fan.call("/api/alerts")).items.length, 1, "a second copy does not alert again");
  const rCopy = (await recluse.call("/api/collection", "POST", { cardId: CARD_D, grader: "raw" })).item.id;
  eq((await fan.call("/api/alerts")).items.length, 1, "a private collector adding the card alerts no one but their friends");
  eq((await fan.call("/api/alerts/seen", "POST", {})).ok, true, "opening the alerts marks them seen");
  eq([(await fan.call("/api/me")).counts.alerts, (await fan.call("/api/alerts")).items[0].unseen], [0, false], "so they stop counting as new");
  const hList = await holder.call("/api/listings", "POST", { collectionId: hCopy, price: 300, trades: false, photo: PHOTO, thumb: THUMB });
  al = (await fan.call("/api/alerts")).items;
  eq([al.length, al[0].kind, al[0].who, al[0].listing.price, al[0].listing.trades, al[0].listing.grader, al[0].unseen], [2, "listed", "holder", 30000, false, "raw", true],
    "when a card you are looking to buy is listed for sale, you are alerted with the price");
  eq((await fan.call("/api/me")).counts.alerts, 1, "and it counts as new");
  await recluse.call("/api/listings", "POST", { collectionId: rCopy, price: 250, trades: true, photo: PHOTO, thumb: THUMB });
  al = (await fan.call("/api/alerts")).items;
  eq([al.length, al[0].who, al[0].whoVisible], [3, "recluse", false], "a private seller's listing alerts too, by username only");
  await holder.call("/api/buying/" + CARD_D, "PUT");
  await holder.call("/api/listings/" + hList.id, "PATCH", { price: 280 });
  eq((await fan.call("/api/alerts")).items.length, 3, "editing a listing does not alert again");
  eq((await holder.call("/api/alerts")).items.map(a => a.who), [], "a listing made before you wanted the card does not alert you later");
  await holder.call("/api/listings/" + hList.id, "DELETE");
  eq((await fan.call("/api/alerts")).items.map(a => a.kind + ":" + a.who), ["listed:recluse", "owned:holder"], "an alert goes when its listing is taken down");
  await fan.call("/api/blocks", "POST", { username: "recluse" });
  eq((await fan.call("/api/alerts")).items.map(a => a.who), ["holder"], "and when you block that member");
  await holder.call("/api/me", "PATCH", { isPublic: false });
  eq((await fan.call("/api/alerts")).items.length, 0, "an alert about a collection goes when that collector turns private");
  await holder.call("/api/me", "PATCH", { isPublic: true });
  eq((await fan.call("/api/alerts")).items.length, 1, "and is back if they turn public again");
  await fan.call("/api/buying/" + CARD_D, "DELETE");
  eq([(await fan.call("/api/alerts")).items.length, (await fan.call("/api/me")).counts.alerts], [0, 0], "taking the card off Looking to buy clears its alerts");
  eq((await anon.call("/api/alerts")).status, 401, "alerts need sign-in");
  await recluse.call("/api/collection/" + rCopy, "DELETE");

  // Bio, and the Collections showcase of public profiles.
  eq((await seller.call("/api/me")).user.bio, "", "a bio starts empty");
  eq((await seller.call("/api/me", "PATCH", { bio: "  Chasing every\n Luffy   serial.  " })).user.bio, "Chasing every Luffy serial.", "a member can write a bio; it is tidied to one line");
  eq((await seller.call("/api/me", "PATCH", { bio: "x".repeat(201) })).error, "bad_bio", "a bio is at most 200 characters");
  eq((await seller.call("/api/me", "PATCH", { stacking: true })).user.bio, "Chasing every Luffy serial.", "other profile changes leave the bio alone");
  eq((await shopper.call("/api/users/seller")).bio, "Chasing every Luffy serial.", "the bio shows on the profile");
  eq((await anon.call("/api/collections")).status, 401, "Collections is for signed-in members");
  const showcase = (await shopper.call("/api/collections")).items;
  const names = showcase.map(u => u.username);
  ok(names.includes("seller") && names.includes("holder"), "Collections shows public collectors who own cards");
  ok(!names.includes("recluse") && !names.includes("hermit"), "private accounts never appear in Collections");
  ok(!names.includes("shopper") && !names.includes("tess"), "accounts with no cards are left out");
  const sRow = showcase.find(u => u.username === "seller");
  eq([sRow.bio, sRow.cards > 0, sRow.preview.length > 0, sRow.preview.length <= 6, sRow.you], ["Chasing every Luffy serial.", true, true, true, false],
    "each collector comes with their bio, card count and a few of their cards");
  eq(new Set(sRow.preview).size, sRow.preview.length, "the preview shows different cards, not duplicate copies");
  eq((await seller.call("/api/collections")).items.find(u => u.username === "seller").you, true, "you see yourself marked as you");
  ok(!(await walker.call("/api/collections")).items.some(u => u.username === "seller"), "blocked accounts do not see each other in Collections");
  await seller.call("/api/me", "PATCH", { isPublic: false });
  ok(!(await shopper.call("/api/collections")).items.some(u => u.username === "seller"), "going private takes you out of Collections at once");
  await seller.call("/api/me", "PATCH", { isPublic: true, stacking: false });

  // The site's keepers can take down any listing; deleting an account removes its listings.
  const keeper = new Client("alpine"); await keeper.signIn();
  ok((await keeper.call("/api/me")).user.isAdmin, "the keeper is signed in");
  const reported = (await keeper.call("/api/admin/reports")).items.find(r => r.reason === "Photo is not the card");
  eq(reported.listing, { removed: true }, "a report about a listing that has since gone says so");
  const s3 = (await seller.call("/api/collection", "POST", { cardId: CARD_D, grader: "raw" })).item.id;
  const made3 = await seller.call("/api/listings", "POST", { ...good, collectionId: s3 });
  await shopper.call("/api/reports", "POST", { username: "seller", reason: "Fake card photo", listingId: made3.id });
  eq((await keeper.call("/api/admin/reports")).items.find(r => r.reason === "Fake card photo").listing.id, made3.id, "a live reported listing is shown to the keeper");
  eq((await keeper.call("/api/listings/" + made3.id, "DELETE")).ok, true, "who can take it down");
  eq((await anon.call("/api/listings?card=" + CARD_D)).items.length, 0, "and it is gone");
  await hermit.call("/api/me", "DELETE", { confirm: "hermit" });
  eq((await anon.call("/api/listings")).items.length, 0, "deleting an account removes its listings");
  eq(Number(env.DB._raw.prepare(`SELECT COUNT(*) n FROM listing_photos`).get().n), 0, "and their photos");

  // ---- switched off --------------------------------------------------------------------------------------------------
  const off = await startServer(PORT + 1, { DB: undefined });
  const cfg = await (await fetch(off.origin + "/api/config")).json();
  eq(cfg.ready, false, "without a database, config says not ready");
  const offMe = await fetch(off.origin + "/api/me");
  eq(offMe.status, 503, "and the API answers 'not switched on'");
  eq((await fetch(off.origin + "/")).status, 200, "while the site itself still loads");
  off.server.close();

  // ---- a database from before the badge existed ---------------------------------------------------------------------
  const old = await startServer(PORT + 2, { BETA_OPEN: "false" });
  old.env.DB._raw.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    is_public INTEGER NOT NULL DEFAULT 0, instagram TEXT NOT NULL DEFAULT '', refs_url TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
    INSERT INTO users (username, is_public, created_at) VALUES ('founder', 1, 1);
    CREATE TABLE collection (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, card_id TEXT NOT NULL,
      grader TEXT NOT NULL, grade TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
    INSERT INTO collection (user_id, card_id, grader, created_at) VALUES (1, 'first-card', 'raw', 10), (1, 'second-card', 'raw', 20), (1, 'third-card', 'raw', 30);
    CREATE TABLE wishlist (user_id INTEGER NOT NULL, card_id TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (user_id, card_id));
    INSERT INTO wishlist (user_id, card_id, created_at) VALUES (1, 'wish-one', 10), (1, 'wish-two', 20);
    CREATE TABLE matches (id INTEGER PRIMARY KEY AUTOINCREMENT, wisher_id INTEGER NOT NULL, owner_id INTEGER NOT NULL, card_id TEXT NOT NULL,
      wisher_status TEXT NOT NULL DEFAULT 'pending', owner_status TEXT NOT NULL DEFAULT 'pending',
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, UNIQUE (wisher_id, owner_id, card_id));
    INSERT INTO matches (wisher_id, owner_id, card_id, wisher_status, owner_status, created_at, updated_at) VALUES
      (1, 2, 'open-card', 'pending', 'pending', 1, 1), (1, 2, 'half-card', 'accepted', 'pending', 1, 1),
      (1, 2, 'chat-card', 'accepted', 'accepted', 1, 1), (1, 2, 'no-card', 'pending', 'declined', 1, 1);`);
  await fetch(old.origin + "/api/me");                       // first request upgrades the database
  eq(Number(old.env.DB._raw.prepare(`SELECT beta_tester b FROM users WHERE username = 'founder'`).get().b), 1,
    "accounts that existed before the badge was added are marked beta testers");
  eq(old.env.DB._raw.prepare(`SELECT card_id FROM collection WHERE user_id = 1 ORDER BY position, created_at DESC, id DESC`).all().map(r => r.card_id),
    ["third-card", "second-card", "first-card"], "collections from before ordering existed keep their newest-first order");
  eq(old.env.DB._raw.prepare(`SELECT card_id FROM wishlist WHERE user_id = 1 ORDER BY position, created_at DESC, card_id`).all().map(r => r.card_id),
    ["wish-two", "wish-one"], "and so do wishlists");
  eq(old.env.DB._raw.prepare(`SELECT card_id FROM matches ORDER BY card_id`).all().map(r => r.card_id), ["chat-card", "no-card"],
    "open requests that came from wishlists are withdrawn; accepted chats and declined requests stay");
  eq(old.env.DB._raw.prepare(`SELECT card_id FROM wishlist WHERE user_id = 1`).all().length, 2, "the wishlists themselves are untouched");
  eq(old.env.DB._raw.prepare(`SELECT COUNT(*) n FROM meta WHERE k = 'requests_from_buying_list'`).get().n, 1, "and the change is recorded so it runs once");
  eq(Number(old.env.DB._raw.prepare(`SELECT COUNT(*) n FROM pragma_table_info('matches') WHERE name = 'listing_id'`).get().n), 1,
    "chat requests from before listings existed gain the listing column");
  await fetch(old.origin + "/api/me");
  eq(Number(old.env.DB._raw.prepare(`SELECT COUNT(*) n FROM pragma_table_info('users') WHERE name = 'beta_tester'`).get().n), 1,
    "the upgrade runs once and is safe to repeat");
  old.server.close();

  console.log(`\nAll ${passed} checks passed.`);
} catch (err) {
  console.error(`\nFAILED after ${passed} checks:\n`, err);
  process.exitCode = 1;
} finally {
  server.close();
}
