// Log Pose accounts API.
//
// The site itself is static files; this Worker only answers /api/* (see
// run_worker_first in wrangler.jsonc) and hands everything else to the asset
// server. It needs: a D1 database bound as DB, a Turnstile secret, and client
// credentials for Google and/or Discord sign-in. If any of those are missing
// the matching feature answers "not set up" instead of failing open.

import { HttpError, json, redirect, now, randomToken, sha256, b64url, parseCookies, cookie, readJson,
  cleanUsername, cleanInstagram, cleanRefsUrl, cleanGrade, cleanPrice, cleanPhoto, cleanBio } from "./util.js";
import { ensureSchema } from "./schema.js";

const SESSION_DAYS = 30;
const SESSION_COOKIE = "lp_s";      // HttpOnly session token
const MARKER_COOKIE = "lp_in";      // readable "signed in" hint for the page script, no secret
const SIGNUP_COOKIE = "lp_signup";  // HttpOnly, between first sign-in and finishing sign-up
const OAUTH_COOKIE = "lp_oauth";    // HttpOnly, state + PKCE verifier for one sign-in attempt
const MAX_WISHLIST = 2000;
const MAX_COLLECTION = 2000;
const MAX_MESSAGE = 1000;
const MAX_LISTINGS = 50;            // cards one member can have for sale at a time
const MAX_PHOTO = 400000;           // base64 characters: about 300 KB of JPEG
const MAX_THUMB = 90000;

const PROVIDERS = {
  google: {
    authUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    scope: "openid",
    pkce: true,
  },
  discord: {
    authUrl: "https://discord.com/oauth2/authorize",
    tokenUrl: "https://discord.com/api/oauth2/token",
    userUrl: "https://discord.com/api/users/@me",
    scope: "identify",
    pkce: false,
  },
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    try {
      return await api(request, env, url);
    } catch (err) {
      if (err instanceof HttpError) return json({ error: err.code, message: err.message }, err.status);
      console.error("api error", err && err.stack ? err.stack : err);
      return json({ error: "server_error", message: "Something went wrong. Please try again." }, 500);
    }
  },
};

// ---------------------------------------------------------------- routing --

async function api(request, env, url) {
  const method = request.method.toUpperCase();
  const path = url.pathname.replace(/\/+$/, "");
  const seg = path.split("/").slice(2).map(s => { try { return decodeURIComponent(s); } catch { return s; } });

  if (path === "/api/config" && method === "GET") {
    return json({
      ready: !!env.DB,
      providers: { google: hasProvider(env, "google"), discord: hasProvider(env, "discord") },
      turnstileSiteKey: env.TURNSTILE_SITE_KEY || "",
      captchaReady: !!(env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET),
    });
  }
  if (!env.DB) throw new HttpError(503, "not_set_up", "Accounts are not switched on yet.");
  await ensureSchema(env.DB);

  // Anything that changes data must come from our own pages: a custom header
  // (which a cross-site form cannot send) and, when the browser gives one, a
  // matching Origin.
  if (method !== "GET" && method !== "HEAD") {
    const origin = request.headers.get("origin");
    if (origin && origin !== url.origin) throw new HttpError(403, "bad_origin", "That request was not allowed.");
    if (request.headers.get("x-requested-with") !== "logpose") {
      throw new HttpError(403, "bad_request", "That request was not allowed.");
    }
  }

  if (seg[0] === "auth" && method === "GET") {
    if (seg[2] === "start") return authStart(request, env, url, seg[1]);
    if (seg[2] === "callback") return authCallback(request, env, url, seg[1]);
  }

  const me = await currentUser(request, env);

  if (path === "/api/me" && method === "GET") return getMe(request, env, me);
  if (path === "/api/signup" && method === "POST") return signup(request, env);
  if (path === "/api/logout" && method === "POST") return logout(request, env);

  // Listings and their photos can be seen by anyone, signed in or not.
  if (seg[0] === "listings" && method === "GET") {
    if (seg.length === 1) return listListings(env, me, url);
    if (seg.length === 3 && seg[2] === "photo") return listingPhoto(env, seg[1], url);
  }

  if (!me) throw new HttpError(401, "signed_out", "Sign in to do that.");

  if (path === "/api/me" && method === "PATCH") return patchMe(request, env, me);
  if (path === "/api/me" && method === "DELETE") return deleteMe(request, env, me);

  if (seg[0] === "order" && seg.length === 2 && method === "PUT") return saveOrder(request, env, me, seg[1]);
  if (seg[0] === "wishlist" || seg[0] === "buying") {
    if (seg.length === 1 && method === "GET") return listCards(env, me, seg[0]);
    if (seg.length === 2 && method === "PUT") return addCard(env, me, seg[0], seg[1]);
    if (seg.length === 2 && method === "DELETE") return removeCard(env, me, seg[0], seg[1]);
  }
  if (seg[0] === "collection") {
    if (seg.length === 1 && method === "GET") return listCollection(env, me);
    if (seg.length === 1 && method === "POST") return addOwned(request, env, me);
    if (seg.length === 2 && method === "PATCH") return editOwned(request, env, me, seg[1]);
    if (seg.length === 2 && method === "DELETE") return removeOwned(env, me, seg[1]);
  }
  if (seg[0] === "folders") {
    if (seg.length === 1 && method === "GET") return listFolders(env, me);
    if (seg.length === 1 && method === "POST") return addFolder(request, env, me);
    if (seg.length === 2 && method === "PATCH") return renameFolder(request, env, me, seg[1]);
    if (seg.length === 2 && method === "DELETE") return removeFolder(env, me, seg[1]);
    if (seg.length === 3 && seg[2] === "cards" && method === "POST") return addFolderCards(request, env, me, seg[1]);
    if (seg.length === 4 && seg[2] === "cards" && method === "DELETE") return removeFolderCard(env, me, seg[1], seg[3]);
  }
  if (path === "/api/card-status" && method === "GET") return cardStatus(env, me, url.searchParams.get("card") || "");
  if (path === "/api/collections" && method === "GET") return listCollections(env, me);
  if (path === "/api/alerts" && method === "GET") return listAlerts(env, me);
  if (path === "/api/alerts/seen" && method === "POST") return seenAlerts(env, me);
  if (seg[0] === "listings") {
    if (seg.length === 1 && method === "POST") return addListing(request, env, me);
    if (seg.length === 2 && method === "PATCH") return editListing(request, env, me, seg[1]);
    if (seg.length === 2 && method === "DELETE") return removeListing(env, me, seg[1]);
    if (seg.length === 3 && seg[2] === "interest" && method === "POST") return askAboutListing(env, me, seg[1]);
    if (seg.length === 3 && seg[2] === "interest" && method === "DELETE") return cancelAsk(env, me, seg[1]);
  }

  if (seg[0] === "requests") {
    if (seg.length === 1 && method === "GET") return listRequests(env, me);
    if (seg.length === 2 && method === "POST") return answerRequest(request, env, me, seg[1]);
  }
  if (seg[0] === "chats") {
    if (seg.length === 1 && method === "GET") return listChats(env, me);
    if (seg.length === 3 && seg[2] === "messages" && method === "GET") return listMessages(env, me, seg[1], url);
    if (seg.length === 3 && seg[2] === "messages" && method === "POST") return sendMessage(request, env, me, seg[1]);
  }
  if (seg[0] === "users") {
    if (seg[1] === "search" && seg.length === 2 && method === "GET") return searchUsers(env, me, url.searchParams.get("q") || "");
    if (seg.length === 2 && method === "GET") return getProfile(env, me, seg[1]);
  }
  if (seg[0] === "friends") {
    if (seg.length === 1 && method === "GET") return listFriends(env, me);
    if (seg.length === 1 && method === "POST") return requestFriend(request, env, me);
    if (seg.length === 2 && method === "POST") return answerFriend(request, env, me, seg[1]);
  }
  if (seg[0] === "blocks") {
    if (seg.length === 1 && method === "GET") return listBlocks(env, me);
    if (seg.length === 1 && method === "POST") return addBlock(request, env, me);
    if (seg.length === 2 && method === "DELETE") return removeBlock(env, me, seg[1]);
  }
  if (path === "/api/reports" && method === "POST") return addReport(request, env, me);
  if (path === "/api/admin/reports" && method === "GET") return adminReports(env, me);

  throw new HttpError(404, "not_found", "There is nothing at that address.");
}

// ----------------------------------------------------------------- helpers --

const q = (env, sql, ...args) => env.DB.prepare(sql).bind(...args);
const pair = (a, b) => (a < b ? [a, b] : [b, a]);

function hasProvider(env, name) {
  const P = name.toUpperCase();
  return !!(env[`${P}_CLIENT_ID`] && env[`${P}_CLIENT_SECRET`]);
}

// While this is "true", every new account is marked a beta tester. The mark is
// stored on the account and is never removed, so switching this off at launch
// stops new badges without touching the ones already given.
function betaOpen(env) {
  return String(env.BETA_OPEN || "").toLowerCase() === "true";
}

function isAdmin(env, username) {
  return String(env.ADMIN_USERNAMES || "").toLowerCase().split(",").map(s => s.trim()).filter(Boolean)
    .includes(String(username).toLowerCase());
}

async function currentUser(request, env) {
  const token = parseCookies(request)[SESSION_COOKIE];
  if (!token) return null;
  const row = await q(env,
    `SELECT u.id, u.username, u.is_public, u.instagram, u.refs_url, u.beta_tester, u.stacking, u.bio, s.expires_at
       FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`, await sha256(token)).first();
  if (!row || row.expires_at < now()) return null;
  return row;
}

// Fixed-window counter. `key` already names the person and the action.
async function limit(env, key, windowSec, max) {
  const w = Math.floor(now() / windowSec);
  const row = await q(env,
    `INSERT INTO rate (k, w, n) VALUES (?1, ?2, 1)
       ON CONFLICT(k) DO UPDATE SET n = CASE WHEN rate.w = ?2 THEN rate.n + 1 ELSE 1 END, w = ?2
       RETURNING n`, key, w).first();
  if (row && row.n > max) throw new HttpError(429, "slow_down", "You are doing that too quickly. Try again in a little while.");
}

let cardIds = null;
async function knownCard(env, request, id) {
  if (!/^[a-z0-9][a-z0-9-]{1,80}$/.test(String(id))) return false;
  if (!cardIds) {
    const res = await env.ASSETS.fetch(new Request(new URL("/assets/cards-index.json", request ? request.url : "https://logpose.cards/")));
    if (!res.ok) throw new HttpError(503, "not_set_up", "The card list could not be loaded.");
    cardIds = new Set(Object.keys(await res.json()));
  }
  return cardIds.has(id);
}

async function userByName(env, username) {
  if (!/^[A-Za-z0-9_]{3,20}$/.test(String(username || ""))) return null;
  return q(env, `SELECT id, username, is_public, instagram, refs_url, beta_tester, stacking, bio FROM users WHERE username = ?`, username).first();
}

async function areFriends(env, a, b) {
  const [lo, hi] = pair(a, b);
  return !!(await q(env, `SELECT 1 x FROM friendships WHERE user_lo = ? AND user_hi = ? AND status = 'accepted'`, lo, hi).first());
}

async function blockedEitherWay(env, a, b) {
  return !!(await q(env,
    `SELECT 1 x FROM blocks WHERE (blocker_id = ?1 AND blocked_id = ?2) OR (blocker_id = ?2 AND blocked_id = ?1)`, a, b).first());
}

const NO_BLOCK = (a, b) =>
  `NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = ${a} AND b.blocked_id = ${b}) OR (b.blocker_id = ${b} AND b.blocked_id = ${a}))`;

const FRIENDS = (a, b) =>
  `EXISTS (SELECT 1 FROM friendships fr WHERE fr.user_lo = MIN(${a}, ${b}) AND fr.user_hi = MAX(${a}, ${b}) AND fr.status = 'accepted')`;

// Who may be sent a chat request about a card: two public accounts, or two
// friends. A private account therefore only ever gets requests with friends.
const MAY_MATCH = (wisher, owner) =>
  `(((SELECT is_public FROM users WHERE id = ${wisher}) = 1 AND (SELECT is_public FROM users WHERE id = ${owner}) = 1)
    OR ${FRIENDS(wisher, owner)})`;

// A request someone sent by asking about a listing is always allowed: the seller
// chose to put the card up for sale, whoever they are. Every other request
// follows the rule above. `m` is the alias of the matches table.
const ALLOWED = m => `(${m}.listing_id IS NOT NULL OR ${MAY_MATCH(`${m}.wisher_id`, `${m}.owner_id`)})`;

// An alert is only shown while it is still true: the member still wants the card,
// neither has blocked the other, and the listing is still up ('listed') or the
// collector still owns the card and may still be matched with them ('owned').
// Written for "alerts a LEFT JOIN listings l ON l.id = a.listing_id".
const ALERT_LIVE = `(EXISTS (SELECT 1 FROM buying bw WHERE bw.user_id = a.user_id AND bw.card_id = a.card_id)
  AND ${NO_BLOCK("a.user_id", "a.actor_id")}
  AND ((a.kind = 'listed' AND l.id IS NOT NULL)
    OR (a.kind = 'owned' AND ${MAY_MATCH("a.user_id", "a.actor_id")}
        AND EXISTS (SELECT 1 FROM collection oc WHERE oc.user_id = a.actor_id AND oc.card_id = a.card_id))))`;
// The same member is not told twice in a day about the same card and the same person.
const ALERT_NEW = (kind) => `NOT EXISTS (SELECT 1 FROM alerts a WHERE a.user_id = w.user_id AND a.kind = '${kind}'
  AND a.card_id = w.card_id AND a.actor_id = ?1 AND a.created_at > ?3 - 86400)`;

// Chat requests come from the "Looking to buy" list (table: buying), never from
// the wishlist. In the matches table the buyer is stored in wisher_id, a name
// kept from when the wishlist did this job.
//
// Create the chat requests that are allowed for cards this person is looking to buy.
// cardId / otherId narrow it to one card or one other person; null means all.
function offerAsWisher(env, userId, cardId, otherId, max) {
  return q(env,
    `INSERT OR IGNORE INTO matches (wisher_id, owner_id, card_id, created_at, updated_at)
     SELECT DISTINCT ?1, c.user_id, c.card_id, ?2, ?2
       FROM buying w JOIN collection c ON c.card_id = w.card_id AND c.user_id <> ?1
      WHERE w.user_id = ?1 AND (?3 IS NULL OR w.card_id = ?3) AND (?4 IS NULL OR c.user_id = ?4)
        AND ${MAY_MATCH("?1", "c.user_id")} AND ${NO_BLOCK("?1", "c.user_id")}
      LIMIT ${Number(max)}`, userId, now(), cardId, otherId).run();
}

// ...and for cards in this person's collection that others are looking to buy.
function offerAsOwner(env, userId, cardId, otherId, max) {
  return q(env,
    `INSERT OR IGNORE INTO matches (wisher_id, owner_id, card_id, created_at, updated_at)
     SELECT DISTINCT w.user_id, ?1, w.card_id, ?2, ?2
       FROM collection c JOIN buying w ON w.card_id = c.card_id AND w.user_id <> ?1
      WHERE c.user_id = ?1 AND (?3 IS NULL OR c.card_id = ?3) AND (?4 IS NULL OR w.user_id = ?4)
        AND ${MAY_MATCH("w.user_id", "?1")} AND ${NO_BLOCK("w.user_id", "?1")}
      LIMIT ${Number(max)}`, userId, now(), cardId, otherId).run();
}

// New friends: open requests for the cards one wants and the other owns, both ways.
async function offerBetween(env, a, b) {
  await offerAsWisher(env, a, null, b, 100);
  await offerAsOwner(env, a, null, b, 100);
}

// Withdraw open requests that are no longer allowed (someone went private, or a
// friendship ended). Chats both people accepted stay; a "no" stays a "no".
function withdrawMatches(env, userId, otherId) {
  return q(env,
    `DELETE FROM matches
      WHERE (wisher_id = ?1 OR owner_id = ?1) AND (?2 IS NULL OR wisher_id = ?2 OR owner_id = ?2)
        AND wisher_status <> 'declined' AND owner_status <> 'declined'
        AND NOT (wisher_status = 'accepted' AND owner_status = 'accepted')
        AND listing_id IS NULL
        AND NOT ${MAY_MATCH("wisher_id", "owner_id")}`, userId, otherId).run();
}

// Both people said yes: open (or reuse) the one chat between them and note the card in it.
async function openChat(env, a, b, cardId) {
  const [lo, hi] = pair(a, b);
  await q(env, `INSERT OR IGNORE INTO chats (user_lo, user_hi, created_at) VALUES (?, ?, ?)`, lo, hi, now()).run();
  const chat = await q(env, `SELECT id FROM chats WHERE user_lo = ? AND user_hi = ?`, lo, hi).first();
  await q(env, `INSERT INTO messages (chat_id, sender_id, kind, body, created_at) VALUES (?, NULL, 'connected', ?, ?)`, chat.id, cardId, now()).run();
  return chat.id;
}

// Statements that take listings down, with their photos. `where` picks them (a
// condition on "listings l", numbered ?1, ?2 …). An open chat request that only
// existed because of the listing goes with it; chats and answered requests stay.
function dropListings(env, where, ...args) {
  const ids = `SELECT l.id FROM listings l WHERE ${where}`;
  return [
    q(env, `DELETE FROM matches WHERE listing_id IN (${ids})
              AND wisher_status <> 'declined' AND owner_status <> 'declined'
              AND NOT (wisher_status = 'accepted' AND owner_status = 'accepted')
              AND NOT (${MAY_MATCH("wisher_id", "owner_id")}
                       AND EXISTS (SELECT 1 FROM buying b WHERE b.user_id = matches.wisher_id AND b.card_id = matches.card_id))`, ...args),
    q(env, `UPDATE matches SET listing_id = NULL WHERE listing_id IN (${ids})`, ...args),
    q(env, `DELETE FROM listing_photos WHERE listing_id IN (${ids})`, ...args),
    q(env, `DELETE FROM listings WHERE id IN (${ids})`, ...args),
  ];
}

// ------------------------------------------------------------------- auth --

function safeNext(v) {
  const s = String(v || "");
  return /^\/(?!\/)[A-Za-z0-9\-._~/?=&%#]*$/.test(s) && s.length < 300 ? s : "/account/";
}

async function authStart(request, env, url, name) {
  const p = PROVIDERS[name];
  if (!p || !hasProvider(env, name)) throw new HttpError(404, "not_set_up", "That sign-in method is not switched on.");
  const state = randomToken(24);
  const verifier = randomToken(48);
  const params = new URLSearchParams({
    client_id: env[`${name.toUpperCase()}_CLIENT_ID`],
    redirect_uri: `${url.origin}/api/auth/${name}/callback`,
    response_type: "code",
    scope: p.scope,
    state,
  });
  if (p.pkce) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
    params.set("code_challenge", b64url(new Uint8Array(digest)));
    params.set("code_challenge_method", "S256");
  }
  const authUrl = env[`${name.toUpperCase()}_AUTH_URL`] || p.authUrl;   // override exists for the local test server only
  const value = [state, verifier, encodeURIComponent(safeNext(url.searchParams.get("next")))].join(".");
  return redirect(`${authUrl}?${params}`, [cookie(OAUTH_COOKIE, value, { maxAge: 600, path: "/api/auth" })]);
}

async function authCallback(request, env, url, name) {
  const p = PROVIDERS[name];
  if (!p || !hasProvider(env, name)) throw new HttpError(404, "not_set_up", "That sign-in method is not switched on.");
  const clear = cookie(OAUTH_COOKIE, "", { maxAge: 0, path: "/api/auth" });
  const [state, verifier, nextEnc] = String(parseCookies(request)[OAUTH_COOKIE] || "").split(".");
  const code = url.searchParams.get("code");
  if (!code || !state || url.searchParams.get("state") !== state) {
    return redirect("/account/?signin=failed", [clear]);
  }
  const doFetch = env.FETCH || fetch;
  const P = name.toUpperCase();
  const form = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    client_id: env[`${P}_CLIENT_ID`],
    client_secret: env[`${P}_CLIENT_SECRET`],
    redirect_uri: `${url.origin}/api/auth/${name}/callback`,
  });
  if (p.pkce) form.set("code_verifier", verifier);

  let providerId = "";
  try {
    const tokRes = await doFetch(p.tokenUrl, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: form.toString(),
    });
    const tok = await tokRes.json();
    if (!tokRes.ok) throw new Error("token exchange refused");
    if (name === "google") {
      // The ID token came straight from Google over TLS in exchange for our
      // client secret, so its payload can be read without re-checking the signature.
      const payload = JSON.parse(atob(String(tok.id_token).split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
      const issOk = payload.iss === "https://accounts.google.com" || payload.iss === "accounts.google.com";
      if (!issOk || payload.aud !== env.GOOGLE_CLIENT_ID || !payload.sub) throw new Error("unexpected id token");
      providerId = String(payload.sub);
    } else {
      const who = await doFetch(p.userUrl, { headers: { authorization: `Bearer ${tok.access_token}` } });
      const body = await who.json();
      if (!who.ok || !body.id) throw new Error("no discord id");
      providerId = String(body.id);
    }
  } catch (err) {
    console.error("sign-in failed", name, String(err));
    return redirect("/account/?signin=failed", [clear]);
  }

  const known = await q(env, `SELECT user_id FROM identities WHERE provider = ? AND provider_id = ?`, name, providerId).first();
  if (known) {
    const cookies = await startSession(env, known.user_id);
    let next = "/account/";
    try { next = safeNext(decodeURIComponent(nextEnc || "")); } catch { /* keep default */ }
    return redirect(next, [clear, ...cookies]);
  }
  // First time we have seen this identity: nothing is created until the person
  // picks a username, confirms their age and passes the captcha.
  const token = randomToken();
  await env.DB.batch([
    q(env, `DELETE FROM pending_signups WHERE expires_at < ?`, now()),
    q(env, `INSERT INTO pending_signups (token_hash, provider, provider_id, expires_at) VALUES (?, ?, ?, ?)`,
      await sha256(token), name, providerId, now() + 1800),
  ]);
  return redirect("/account/?signup=1", [clear, cookie(SIGNUP_COOKIE, token, { maxAge: 1800 })]);
}

async function startSession(env, userId) {
  const token = randomToken();
  const ttl = SESSION_DAYS * 86400;
  await env.DB.batch([
    q(env, `DELETE FROM sessions WHERE expires_at < ?`, now()),
    q(env, `INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)`,
      await sha256(token), userId, now(), now() + ttl),
  ]);
  return [cookie(SESSION_COOKIE, token, { maxAge: ttl }), cookie(MARKER_COOKIE, "1", { maxAge: ttl, httpOnly: false })];
}

async function pendingSignup(request, env) {
  const token = parseCookies(request)[SIGNUP_COOKIE];
  if (!token) return null;
  const row = await q(env, `SELECT token_hash, provider, provider_id, expires_at FROM pending_signups WHERE token_hash = ?`,
    await sha256(token)).first();
  return row && row.expires_at >= now() ? row : null;
}

async function verifyCaptcha(request, env, token) {
  if (!env.TURNSTILE_SECRET) throw new HttpError(503, "not_set_up", "Sign-up is not switched on yet.");
  if (!token || typeof token !== "string" || token.length > 4000) {
    throw new HttpError(400, "captcha", "Please complete the captcha.");
  }
  const body = new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token });
  const ip = request.headers.get("cf-connecting-ip");
  if (ip) body.set("remoteip", ip);
  let ok = false;
  try {
    const res = await (env.FETCH || fetch)("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: body.toString(),
    });
    ok = !!(await res.json()).success;
  } catch { ok = false; }
  if (!ok) throw new HttpError(400, "captcha", "The captcha did not pass. Please try it again.");
}

async function signup(request, env) {
  const pending = await pendingSignup(request, env);
  if (!pending) throw new HttpError(400, "signup_expired", "That sign-up has expired. Please sign in again to restart it.");
  const body = await readJson(request);
  const username = cleanUsername(body.username);
  if (body.adult !== true) throw new HttpError(400, "adult", "Accounts are for people aged 18 or over.");
  if (body.terms !== true) throw new HttpError(400, "terms", "Please accept the terms to create an account.");
  await verifyCaptcha(request, env, body.captcha);

  let userId;
  try {
    const r = await q(env, `INSERT INTO users (username, is_public, beta_tester, created_at) VALUES (?, ?, ?, ?)`,
      username, body.isPublic === true ? 1 : 0, betaOpen(env) ? 1 : 0, now()).run();
    userId = r.meta.last_row_id;
  } catch {
    throw new HttpError(409, "username_taken", "That username is taken. Try another.");
  }
  try {
    await env.DB.batch([
      q(env, `INSERT INTO identities (provider, provider_id, user_id) VALUES (?, ?, ?)`, pending.provider, pending.provider_id, userId),
      q(env, `DELETE FROM pending_signups WHERE token_hash = ?`, pending.token_hash),
    ]);
  } catch {
    await q(env, `DELETE FROM users WHERE id = ?`, userId).run();
    throw new HttpError(409, "already_registered", "That sign-in already has an account. Please sign in.");
  }
  const cookies = await startSession(env, userId);
  return json({ ok: true, username }, 200, { "set-cookie": [...cookies, cookie(SIGNUP_COOKIE, "", { maxAge: 0 })] });
}

async function logout(request, env) {
  const token = parseCookies(request)[SESSION_COOKIE];
  if (token) await q(env, `DELETE FROM sessions WHERE token_hash = ?`, await sha256(token)).run();
  return json({ ok: true }, 200, { "set-cookie": [
    cookie(SESSION_COOKIE, "", { maxAge: 0 }), cookie(MARKER_COOKIE, "", { maxAge: 0, httpOnly: false }),
    cookie(SIGNUP_COOKIE, "", { maxAge: 0 }) ] });
}

// ---------------------------------------------------------------- account --

function publicUser(u) {
  return { username: u.username, isPublic: !!u.is_public, instagram: u.instagram || "", refsUrl: u.refs_url || "",
    betaTester: !!u.beta_tester,
    stacking: !!u.stacking,     // show duplicate copies in the collection as one stack
    bio: u.bio || "" };
}

async function getMe(request, env, me) {
  if (!me) {
    const pending = await pendingSignup(request, env);
    const headers = parseCookies(request)[MARKER_COOKIE]
      ? { "set-cookie": [cookie(MARKER_COOKIE, "", { maxAge: 0, httpOnly: false })] } : {};
    return json({ user: null, signupPending: !!pending }, 200, headers);
  }
  const [reqs, unread, friends, alerts] = await env.DB.batch([
    q(env, `SELECT COUNT(*) n FROM matches m
             WHERE ((m.wisher_id = ?1 AND m.wisher_status = 'pending' AND m.owner_status <> 'declined')
                 OR (m.owner_id = ?1 AND m.owner_status = 'pending' AND m.wisher_status <> 'declined'))
               AND ${ALLOWED("m")} AND ${NO_BLOCK("m.wisher_id", "m.owner_id")}`, me.id),
    q(env, `SELECT COUNT(*) n FROM messages mm JOIN chats c ON c.id = mm.chat_id
             WHERE (c.user_lo = ?1 OR c.user_hi = ?1) AND (mm.sender_id IS NULL OR mm.sender_id <> ?1)
               AND mm.id > COALESCE((SELECT last_read_id FROM chat_reads r WHERE r.chat_id = c.id AND r.user_id = ?1), 0)`, me.id),
    q(env, `SELECT COUNT(*) n FROM friendships WHERE (user_lo = ?1 OR user_hi = ?1) AND status = 'pending' AND requested_by <> ?1`, me.id),
    q(env, `SELECT COUNT(*) n FROM alerts a LEFT JOIN listings l ON l.id = a.listing_id WHERE a.user_id = ? AND a.seen = 0 AND ${ALERT_LIVE}`, me.id),
  ]);
  return json({
    user: { ...publicUser(me), isAdmin: isAdmin(env, me.username) },
    counts: { requests: reqs.results[0].n, unread: unread.results[0].n, friendRequests: friends.results[0].n, alerts: alerts.results[0].n },
  });
}

async function patchMe(request, env, me) {
  const body = await readJson(request);
  await limit(env, `profile:${me.id}`, 3600, 60);
  const instagram = "instagram" in body ? cleanInstagram(body.instagram) : me.instagram;
  const refsUrl = "refsUrl" in body ? cleanRefsUrl(body.refsUrl) : me.refs_url;
  const isPublic = "isPublic" in body ? (body.isPublic === true ? 1 : 0) : me.is_public;
  const stacking = "stacking" in body ? (body.stacking === true ? 1 : 0) : (me.stacking ? 1 : 0);
  const bio = "bio" in body ? cleanBio(body.bio) : (me.bio || "");
  await q(env, `UPDATE users SET instagram = ?, refs_url = ?, is_public = ?, stacking = ?, bio = ? WHERE id = ?`, instagram, refsUrl, isPublic, stacking, bio, me.id).run();
  if (isPublic && !me.is_public) {
    // Newly public: open requests with the other public accounts whose lists meet this one's.
    await offerAsOwner(env, me.id, null, null, 300);
    await offerAsWisher(env, me.id, null, null, 300);
  }
  if (!isPublic && me.is_public) {
    // Gone private: withdraw open requests with everyone who is not a friend.
    await withdrawMatches(env, me.id, null);
  }
  return json({ ok: true, user: { username: me.username, isPublic: !!isPublic, instagram, refsUrl, betaTester: !!me.beta_tester, stacking: !!stacking, bio } });
}

async function deleteMe(request, env, me) {
  const body = await readJson(request);
  if (String(body.confirm || "").toLowerCase() !== me.username.toLowerCase()) {
    throw new HttpError(400, "confirm", "Type your username to confirm.");
  }
  const id = me.id;
  await env.DB.batch([
    q(env, `DELETE FROM messages WHERE chat_id IN (SELECT id FROM chats WHERE user_lo = ?1 OR user_hi = ?1)`, id),
    q(env, `DELETE FROM chat_reads WHERE chat_id IN (SELECT id FROM chats WHERE user_lo = ?1 OR user_hi = ?1)`, id),
    q(env, `DELETE FROM chats WHERE user_lo = ?1 OR user_hi = ?1`, id),
    q(env, `DELETE FROM matches WHERE wisher_id = ?1 OR owner_id = ?1`, id),
    q(env, `DELETE FROM listing_photos WHERE listing_id IN (SELECT id FROM listings WHERE user_id = ?)`, id),
    q(env, `DELETE FROM listings WHERE user_id = ?`, id),
    q(env, `DELETE FROM alerts WHERE user_id = ?1 OR actor_id = ?1`, id),
    q(env, `DELETE FROM friendships WHERE user_lo = ?1 OR user_hi = ?1`, id),
    q(env, `DELETE FROM blocks WHERE blocker_id = ?1 OR blocked_id = ?1`, id),
    q(env, `DELETE FROM wishlist WHERE user_id = ?`, id),
    q(env, `DELETE FROM folder_cards WHERE folder_id IN (SELECT id FROM folders WHERE user_id = ?)`, id),
    q(env, `DELETE FROM folders WHERE user_id = ?`, id),
    q(env, `DELETE FROM buying WHERE user_id = ?`, id),
    q(env, `DELETE FROM collection WHERE user_id = ?`, id),
    q(env, `UPDATE reports SET reporter_id = NULL WHERE reporter_id = ?`, id),
    q(env, `UPDATE reports SET reported_id = NULL WHERE reported_id = ?`, id),
    q(env, `DELETE FROM rate WHERE k LIKE ?`, `%:${id}`),
    q(env, `DELETE FROM sessions WHERE user_id = ?`, id),
    q(env, `DELETE FROM identities WHERE user_id = ?`, id),
    q(env, `DELETE FROM users WHERE id = ?`, id),
  ]);
  return json({ ok: true }, 200, { "set-cookie": [
    cookie(SESSION_COOKIE, "", { maxAge: 0 }), cookie(MARKER_COOKIE, "", { maxAge: 0, httpOnly: false }) ] });
}

// --------------------------------------------------- wishlist + collection --

// The two plain card lists. "wishlist" is just a list shown on the profile.
// "buying" (Looking to buy) is the one that raises chat requests with owners.
const CARD_LISTS = {
  wishlist: { full: "Your wishlist is full." },
  buying: { full: "Your Looking to buy list is full." },
};

async function listCards(env, me, table) {
  const r = await q(env, `SELECT card_id, created_at FROM ${table} WHERE user_id = ? ORDER BY position, created_at DESC, card_id`, me.id).all();
  return json({ items: r.results.map(x => ({ cardId: x.card_id, addedAt: x.created_at })) });
}

async function addCard(env, me, table, cardId) {
  if (!(await knownCard(env, null, cardId))) throw new HttpError(404, "unknown_card", "That card is not in the ledger.");
  await limit(env, `add:${me.id}`, 3600, 600);
  const count = await q(env, `SELECT COUNT(*) n FROM ${table} WHERE user_id = ?`, me.id).first();
  if (count.n >= MAX_WISHLIST) throw new HttpError(400, "full", CARD_LISTS[table].full);
  await q(env, `INSERT OR IGNORE INTO ${table} (user_id, card_id, created_at, position)
     VALUES (?1, ?2, ?3, (SELECT COALESCE(MIN(position), 0) - 1 FROM ${table} WHERE user_id = ?1))`, me.id, cardId, now()).run();
  // Offer a chat with the collectors who own this card and may be matched with this account.
  if (table === "buying") await offerAsWisher(env, me.id, cardId, null, 25);
  return json({ ok: true });
}

async function removeCard(env, me, table, cardId) {
  const steps = [q(env, `DELETE FROM ${table} WHERE user_id = ? AND card_id = ?`, me.id, cardId)];
  if (table === "buying") {
    // A request sent by asking about a listing does not depend on this list, so it stays.
    steps.push(q(env, `DELETE FROM matches WHERE wisher_id = ? AND card_id = ? AND listing_id IS NULL
                         AND NOT (wisher_status = 'accepted' AND owner_status = 'accepted')`, me.id, cardId));
  }
  await env.DB.batch(steps);
  return json({ ok: true });
}

// ---- Sets tab: tracked sets and the member's own folders ---------------------
const MAX_FOLDERS = 60;
const MAX_FOLDER_CARDS = 1000;
let setRefs = null;
// The site's sets, by the last part of their /event/<slug>/ address.
async function knownSet(env, request, ref) {
  if (!/^[a-z0-9][a-z0-9-]{1,120}$/.test(String(ref))) return false;
  if (!setRefs) {
    const res = await env.ASSETS.fetch(new Request(new URL("/assets/sets-index.json", request.url)));
    if (!res.ok) throw new HttpError(503, "not_set_up", "The list of sets could not be loaded.");
    setRefs = new Set(Object.keys(await res.json()));
  }
  return setRefs.has(ref);
}
function cleanFolderName(v) {
  const name = String(v == null ? "" : v).replace(/\s+/g, " ").trim();
  if (name.length < 1 || name.length > 40) throw new HttpError(400, "bad_name", "Give the folder a name of up to 40 characters.");
  return name;
}
async function myFolder(env, me, id) {
  const n = Number(id);
  const f = Number.isInteger(n) && n > 0 ? await q(env, `SELECT id, kind, name, ref FROM folders WHERE id = ? AND user_id = ?`, n, me.id).first() : null;
  if (!f) throw new HttpError(404, "not_found", "That folder was not found.");
  return f;
}

async function listFolders(env, me) {
  const [folders, cards] = await Promise.all([
    q(env, `SELECT id, kind, name, ref, created_at FROM folders WHERE user_id = ? ORDER BY created_at, id`, me.id).all(),
    q(env, `SELECT fc.folder_id, fc.card_id FROM folder_cards fc JOIN folders f ON f.id = fc.folder_id
             WHERE f.user_id = ? ORDER BY fc.created_at, fc.card_id`, me.id).all(),
  ]);
  const by = new Map();
  for (const c of cards.results) { if (!by.has(c.folder_id)) by.set(c.folder_id, []); by.get(c.folder_id).push(c.card_id); }
  return json({ items: folders.results.map(f => ({ id: f.id, kind: f.kind, name: f.name, ref: f.ref, cardIds: by.get(f.id) || [], addedAt: f.created_at })) });
}

async function addFolder(request, env, me) {
  const body = await readJson(request);
  const kind = body.kind === "set" ? "set" : "custom";
  await limit(env, `folder:${me.id}`, 3600, 120);
  const count = await q(env, `SELECT COUNT(*) n FROM folders WHERE user_id = ?`, me.id).first();
  if (kind === "set") {
    const ref = String(body.ref || "");
    if (!(await knownSet(env, request, ref))) throw new HttpError(404, "unknown_set", "That set is not on Log Pose.");
    const had = await q(env, `SELECT id FROM folders WHERE user_id = ? AND kind = 'set' AND ref = ?`, me.id, ref).first();
    if (had) return json({ ok: true, id: had.id });
    if (count.n >= MAX_FOLDERS) throw new HttpError(400, "full", "You are tracking as many sets and folders as an account can hold.");
    const r = await q(env, `INSERT INTO folders (user_id, kind, name, ref, created_at) VALUES (?, 'set', '', ?, ?)`, me.id, ref, now()).run();
    return json({ ok: true, id: r.meta.last_row_id });
  }
  const name = cleanFolderName(body.name);
  if (count.n >= MAX_FOLDERS) throw new HttpError(400, "full", "You are tracking as many sets and folders as an account can hold.");
  const r = await q(env, `INSERT INTO folders (user_id, kind, name, ref, created_at) VALUES (?, 'custom', ?, '', ?)`, me.id, name, now()).run();
  return json({ ok: true, id: r.meta.last_row_id });
}

async function renameFolder(request, env, me, id) {
  const f = await myFolder(env, me, id);
  if (f.kind !== "custom") throw new HttpError(400, "not_custom", "Only your own folders can be renamed.");
  const name = cleanFolderName((await readJson(request)).name);
  await q(env, `UPDATE folders SET name = ? WHERE id = ?`, name, f.id).run();
  return json({ ok: true });
}

async function removeFolder(env, me, id) {
  const f = await myFolder(env, me, id);
  await env.DB.batch([q(env, `DELETE FROM folder_cards WHERE folder_id = ?`, f.id), q(env, `DELETE FROM folders WHERE id = ?`, f.id)]);
  return json({ ok: true });
}

// Add one or many cards to a folder the member made. Cards already in it are left as they are.
async function addFolderCards(request, env, me, id) {
  const f = await myFolder(env, me, id);
  if (f.kind !== "custom") throw new HttpError(400, "not_custom", "A tracked set's cards come from the set itself.");
  const body = await readJson(request, 60000);
  const ids = Array.isArray(body.cardIds) ? [...new Set(body.cardIds.map(String))] : null;
  if (!ids || !ids.length || ids.length > MAX_FOLDER_CARDS) throw new HttpError(400, "bad_cards", "Those cards could not be added.");
  for (const c of ids) if (!(await knownCard(env, request, c))) throw new HttpError(404, "unknown_card", "That card is not in the ledger.");
  await limit(env, `foldercards:${me.id}`, 3600, 300);
  const count = await q(env, `SELECT COUNT(*) n FROM folder_cards WHERE folder_id = ?`, f.id).first();
  if (count.n + ids.length > MAX_FOLDER_CARDS) throw new HttpError(400, "full", `A folder holds up to ${MAX_FOLDER_CARDS} cards.`);
  const t = now();
  const steps = [];
  for (let i = 0; i < ids.length; i += 50) {
    steps.push(q(env, `INSERT OR IGNORE INTO folder_cards (folder_id, card_id, created_at) SELECT ?1, value, ?2 FROM json_each(?3)`,
      f.id, t, JSON.stringify(ids.slice(i, i + 50))));
  }
  await env.DB.batch(steps);
  return json({ ok: true });
}

async function removeFolderCard(env, me, id, cardId) {
  const f = await myFolder(env, me, id);
  await q(env, `DELETE FROM folder_cards WHERE folder_id = ? AND card_id = ?`, f.id, String(cardId)).run();
  return json({ ok: true });
}

// Save the order a member arranged one of their lists in. The page
// sends the whole list, first to last; anything it leaves out keeps its place.
async function saveOrder(request, env, me, which) {
  const body = await readJson(request);
  await limit(env, `order:${me.id}`, 60, 30);
  if (which === "collection") {
    const ids = Array.isArray(body.ids) ? [...new Set(body.ids.map(Number))] : null;
    if (!ids || ids.length > MAX_COLLECTION || ids.some(n => !Number.isInteger(n) || n < 1)) {
      throw new HttpError(400, "bad_order", "That order could not be saved.");
    }
    await q(env,
      `UPDATE collection SET position = (SELECT j.key FROM json_each(?1) j WHERE j.value = collection.id)
        WHERE user_id = ?2 AND id IN (SELECT value FROM json_each(?1))`, JSON.stringify(ids), me.id).run();
    return json({ ok: true });
  }
  if (which === "wishlist" || which === "buying") {
    const ids = Array.isArray(body.cardIds) ? [...new Set(body.cardIds.map(String))] : null;
    if (!ids || ids.length > MAX_WISHLIST || ids.some(c => !/^[a-z0-9][a-z0-9-]{1,80}$/.test(c))) {
      throw new HttpError(400, "bad_order", "That order could not be saved.");
    }
    await q(env,
      `UPDATE ${which} SET position = (SELECT j.key FROM json_each(?1) j WHERE j.value = ${which}.card_id)
        WHERE user_id = ?2 AND card_id IN (SELECT value FROM json_each(?1))`, JSON.stringify(ids), me.id).run();
    return json({ ok: true });
  }
  throw new HttpError(404, "not_found", "There is nothing at that address.");
}

const ownedOut = x => ({ id: x.id, cardId: x.card_id, grader: x.grader, grade: x.grade, addedAt: x.created_at,
  listing: x.listing_id ? { id: x.listing_id, price: x.price_cents, trades: !!x.trades, v: x.photo_v, at: x.listed_at } : null });
const OWNED = `SELECT c.id, c.card_id, c.grader, c.grade, c.created_at, l.id listing_id, l.price_cents, l.trades, l.photo_v, l.created_at listed_at
                 FROM collection c LEFT JOIN listings l ON l.collection_id = c.id`;

async function listCollection(env, me) {
  const r = await q(env, `${OWNED} WHERE c.user_id = ? ORDER BY c.position, c.created_at DESC, c.id DESC`, me.id).all();
  return json({ items: r.results.map(ownedOut) });
}

async function addOwned(request, env, me) {
  const body = await readJson(request);
  const cardId = String(body.cardId || "");
  if (!(await knownCard(env, request, cardId))) throw new HttpError(404, "unknown_card", "That card is not in the ledger.");
  const g = cleanGrade(body.grader, body.grade);
  await limit(env, `add:${me.id}`, 3600, 600);
  const count = await q(env, `SELECT COUNT(*) n FROM collection WHERE user_id = ?`, me.id).first();
  if (count.n >= MAX_COLLECTION) throw new HttpError(400, "full", "Your collection is full.");
  const r = await q(env,
    `INSERT INTO collection (user_id, card_id, grader, grade, created_at, position)
     VALUES (?1, ?2, ?3, ?4, ?5, (SELECT COALESCE(MIN(position), 0) - 1 FROM collection WHERE user_id = ?1))`,
    me.id, cardId, g.grader, g.grade, now()).run();
  await offerAsOwner(env, me.id, cardId, null, 25);
  // Tell the members who were just sent a chat request about this card that someone
  // now owns it. Only for the first copy, and only where a request is open between them.
  await q(env,
    `INSERT INTO alerts (user_id, kind, card_id, actor_id, created_at)
     SELECT w.user_id, 'owned', w.card_id, ?1, ?3 FROM buying w
      WHERE w.card_id = ?2 AND w.user_id <> ?1
        AND (SELECT COUNT(*) FROM collection c WHERE c.user_id = ?1 AND c.card_id = ?2) = 1
        AND EXISTS (SELECT 1 FROM matches m WHERE m.wisher_id = w.user_id AND m.owner_id = ?1 AND m.card_id = ?2
                      AND m.wisher_status <> 'declined' AND m.owner_status <> 'declined')
        AND ${NO_BLOCK("?1", "w.user_id")} AND ${ALERT_NEW("owned")}
      LIMIT 200`, me.id, cardId, now()).run();
  return json({ ok: true, item: { id: r.meta.last_row_id, cardId, grader: g.grader, grade: g.grade } });
}

async function editOwned(request, env, me, idRaw) {
  const body = await readJson(request);
  const g = cleanGrade(body.grader, body.grade);
  const r = await q(env, `UPDATE collection SET grader = ?, grade = ? WHERE id = ? AND user_id = ?`, g.grader, g.grade, Number(idRaw) || 0, me.id).run();
  if (!r.meta.changes) throw new HttpError(404, "not_found", "That entry is not in your collection.");
  return json({ ok: true });
}

async function removeOwned(env, me, idRaw) {
  const row = await q(env, `SELECT card_id FROM collection WHERE id = ? AND user_id = ?`, Number(idRaw) || 0, me.id).first();
  if (!row) throw new HttpError(404, "not_found", "That entry is not in your collection.");
  // A card that leaves the collection can no longer be for sale.
  await env.DB.batch([
    ...dropListings(env, `l.collection_id = ?1 AND l.user_id = ?2`, Number(idRaw) || 0, me.id),
    q(env, `DELETE FROM collection WHERE id = ? AND user_id = ?`, Number(idRaw) || 0, me.id),
  ]);
  const left = await q(env, `SELECT COUNT(*) n FROM collection WHERE user_id = ? AND card_id = ?`, me.id, row.card_id).first();
  if (!left.n) {
    await q(env, `DELETE FROM matches WHERE owner_id = ? AND card_id = ? AND NOT (wisher_status = 'accepted' AND owner_status = 'accepted')`, me.id, row.card_id).run();
  }
  return json({ ok: true });
}

async function cardStatus(env, me, cardId) {
  const [w, b, c] = await env.DB.batch([
    q(env, `SELECT 1 x FROM wishlist WHERE user_id = ? AND card_id = ?`, me.id, cardId),
    q(env, `SELECT 1 x FROM buying WHERE user_id = ? AND card_id = ?`, me.id, cardId),
    q(env, `${OWNED} WHERE c.user_id = ? AND c.card_id = ? ORDER BY c.id`, me.id, cardId),
  ]);
  return json({ wished: w.results.length > 0, buying: b.results.length > 0, owned: c.results.map(ownedOut) });
}

// ---------------------------------------------------------- chat requests --

async function listRequests(env, me) {
  const r = await q(env,
    `SELECT m.id, m.card_id, m.wisher_id, m.owner_id, m.wisher_status, m.owner_status, m.created_at,
            uw.username wname, uo.username oname,
            (SELECT c.id FROM chats c WHERE c.user_lo = MIN(m.wisher_id, m.owner_id) AND c.user_hi = MAX(m.wisher_id, m.owner_id)) chat_id,
            ${ALLOWED("m")} allowed, m.listing_id, l.price_cents, l.trades,
            uw.is_public wpub, uo.is_public opub, ${FRIENDS("m.wisher_id", "m.owner_id")} fr
       FROM matches m JOIN users uw ON uw.id = m.wisher_id JOIN users uo ON uo.id = m.owner_id
       LEFT JOIN listings l ON l.id = m.listing_id
      WHERE (m.wisher_id = ?1 OR m.owner_id = ?1) AND ${NO_BLOCK("m.wisher_id", "m.owner_id")}
      ORDER BY m.updated_at DESC, m.id DESC LIMIT 300`, me.id).all();
  const items = [];
  for (const m of r.results) {
    const iAmWisher = m.wisher_id === me.id;
    const mine = iAmWisher ? m.wisher_status : m.owner_status;
    const theirs = iAmWisher ? m.owner_status : m.wisher_status;
    const connected = mine === "accepted" && theirs === "accepted";
    if (mine === "declined" || theirs === "declined") continue;   // a "no" from either side closes it quietly
    if (!connected && !m.allowed) continue;                        // one of them has since gone private
    items.push({
      id: m.id, cardId: m.card_id, role: iAmWisher ? "buyer" : "owner",
      other: iAmWisher ? m.oname : m.wname,
      // Whether this person can open the other's profile (a private account's is for friends only).
      otherVisible: !!((iAmWisher ? m.opub : m.wpub) || m.fr),
      // Set when the request came from the buyer asking about a listing.
      listing: m.listing_id ? { id: m.listing_id, price: m.price_cents, trades: !!m.trades } : null,
      mine, theirs, connected, chatId: connected ? m.chat_id : null, createdAt: m.created_at,
    });
  }
  return json({ items });
}

async function answerRequest(request, env, me, idRaw) {
  const body = await readJson(request);
  const action = body.action;
  if (action !== "accept" && action !== "decline") throw new HttpError(400, "bad_action", "Choose accept or decline.");
  const m = await q(env, `SELECT m.*, ${ALLOWED("m")} allowed FROM matches m WHERE m.id = ?`, Number(idRaw) || 0).first();
  if (!m || (m.wisher_id !== me.id && m.owner_id !== me.id)) throw new HttpError(404, "not_found", "That chat request no longer exists.");
  const iAmWisher = m.wisher_id === me.id;
  const otherId = iAmWisher ? m.owner_id : m.wisher_id;
  const theirs = iAmWisher ? m.owner_status : m.wisher_status;
  if (theirs === "declined" || !m.allowed || await blockedEitherWay(env, me.id, otherId)) {
    throw new HttpError(404, "not_found", "That chat request no longer exists.");
  }
  const column = iAmWisher ? "wisher_status" : "owner_status";
  const status = action === "accept" ? "accepted" : "declined";
  await q(env, `UPDATE matches SET ${column} = ?, updated_at = ? WHERE id = ?`, status, now(), m.id).run();
  if (status !== "accepted" || theirs !== "accepted") return json({ ok: true, connected: false });

  return json({ ok: true, connected: true, chatId: await openChat(env, me.id, otherId, m.card_id) });
}

// ------------------------------------------------------------ collections --

// A shuffled showcase of public collectors: only accounts set to public, only
// ones with at least one card, and never anyone in a block with the viewer.
// A new call gives a new shuffle. Like every profile, it is for signed-in members.
async function listCollections(env, me) {
  const people = await q(env,
    `SELECT u.id, u.username, u.beta_tester, u.bio,
            (SELECT COUNT(*) FROM collection c WHERE c.user_id = u.id) cards,
            (SELECT COUNT(*) FROM listings l WHERE l.user_id = u.id) selling
       FROM users u
      WHERE u.is_public = 1 AND EXISTS (SELECT 1 FROM collection c WHERE c.user_id = u.id)
        AND ${NO_BLOCK("?1", "u.id")}
      ORDER BY RANDOM() LIMIT 48`, me.id).all();
  if (!people.results.length) return json({ items: [] });
  // The first few different cards of each collection, in the owner's own order.
  const first = await q(env,
    `SELECT user_id, card_id FROM (
       SELECT user_id, card_id, ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY p, card_id) rn FROM (
         SELECT user_id, card_id, MIN(position) p FROM collection
          WHERE user_id IN (SELECT value FROM json_each(?1)) GROUP BY user_id, card_id))
      WHERE rn <= 6 ORDER BY user_id, rn`, JSON.stringify(people.results.map(u => u.id))).all();
  const cards = {};
  for (const r of first.results) (cards[r.user_id] = cards[r.user_id] || []).push(r.card_id);
  return json({ items: people.results.map(u => ({
    username: u.username, betaTester: !!u.beta_tester, bio: u.bio || "", cards: u.cards, selling: u.selling,
    preview: cards[u.id] || [], you: u.id === me.id,
  })) });
}

// ----------------------------------------------------------------- alerts --

// What a member has been told about cards on their Looking to buy list, newest first.
async function listAlerts(env, me) {
  const [, r] = await env.DB.batch([
    q(env, `DELETE FROM alerts WHERE user_id = ? AND created_at < ?`, me.id, now() - 60 * 86400),
    q(env,
      `SELECT a.id, a.kind, a.card_id, a.created_at, a.seen, u.username,
              (u.is_public = 1 OR ${FRIENDS("a.user_id", "a.actor_id")}) visible,
              l.id listing_id, l.price_cents, l.trades, c.grader, c.grade
         FROM alerts a JOIN users u ON u.id = a.actor_id
         LEFT JOIN listings l ON l.id = a.listing_id LEFT JOIN collection c ON c.id = l.collection_id
        WHERE a.user_id = ? AND ${ALERT_LIVE}
        ORDER BY a.id DESC LIMIT 100`, me.id),
  ]);
  return json({ items: r.results.map(a => ({
    id: a.id, kind: a.kind, cardId: a.card_id, at: a.created_at, unseen: !a.seen,
    who: a.username, whoVisible: !!a.visible,
    listing: a.listing_id ? { id: a.listing_id, price: a.price_cents, trades: !!a.trades, grader: a.grader, grade: a.grade } : null,
  })) });
}

async function seenAlerts(env, me) {
  await q(env, `UPDATE alerts SET seen = 1 WHERE user_id = ? AND seen = 0`, me.id).run();
  return json({ ok: true });
}

// --------------------------------------------------------------- listings --

const listingId = raw => (/^\d{1,12}$/.test(String(raw)) ? Number(raw) : 0);

// Everything for sale, newest first; ?card= narrows it to one card. Anyone can
// read this. A signed-in member also gets where they stand with each seller.
async function listListings(env, me, url) {
  const cardId = url.searchParams.get("card") || "";
  if (cardId && !/^[a-z0-9][a-z0-9-]{1,80}$/.test(cardId)) return json({ viewer: null, items: [] });
  const meId = me ? me.id : 0;   // no account has id 0
  const r = await q(env,
    `SELECT l.id, l.card_id, l.user_id, l.collection_id, l.price_cents, l.trades, l.photo_v, l.created_at,
            c.grader, c.grade, u.username, u.beta_tester,
            (u.is_public = 1 OR ${FRIENDS("?1", "l.user_id")}) visible,
            (SELECT CASE WHEN m.wisher_status = 'accepted' AND m.owner_status = 'accepted' THEN 'chat'
                         WHEN m.wisher_status = 'accepted' THEN 'sent' END
               FROM matches m WHERE m.wisher_id = ?1 AND m.owner_id = l.user_id AND m.card_id = l.card_id) state,
            (SELECT ch.id FROM chats ch WHERE ch.user_lo = MIN(?1, l.user_id) AND ch.user_hi = MAX(?1, l.user_id)) chat_id
       FROM listings l JOIN collection c ON c.id = l.collection_id JOIN users u ON u.id = l.user_id
      WHERE (?2 = '' OR l.card_id = ?2) AND ${NO_BLOCK("?1", "l.user_id")}
      ORDER BY l.created_at DESC, l.id DESC LIMIT ?3`, meId, cardId, cardId ? 100 : 1000).all();
  const items = r.results.map(x => {
    const mine = x.user_id === meId;
    return {
      id: x.id, cardId: x.card_id, price: x.price_cents, trades: !!x.trades, grader: x.grader, grade: x.grade,
      seller: x.username, sellerBeta: !!x.beta_tester,
      sellerLink: !!me && !!x.visible,   // a private seller shows a username only
      at: x.created_at, v: x.photo_v, mine,
      entry: mine ? x.collection_id : null,   // the seller's own collection entry, for the Edit link
      // "chat": you two already have a chat. "sent": you asked and the seller has not said yes.
      state: !me || mine ? null : x.chat_id ? "chat" : x.state || null,
      chatId: me && !mine && x.chat_id ? x.chat_id : null,
    };
  });
  let viewer = null;
  if (me) {
    viewer = { username: me.username, isAdmin: isAdmin(env, me.username) };
    if (cardId) {
      // The viewer's own copies of this card, so the page can offer "List yours".
      const own = await q(env, `${OWNED} WHERE c.user_id = ? AND c.card_id = ? ORDER BY c.id`, me.id, cardId).all();
      viewer.owned = own.results.map(ownedOut);
    }
  }
  return json({ viewer, items });
}

async function listingPhoto(env, idRaw, url) {
  const column = url.searchParams.get("s") === "t" ? "thumb" : "full";
  const row = await q(env, `SELECT ${column} data FROM listing_photos WHERE listing_id = ?`, listingId(idRaw)).first();
  if (!row) throw new HttpError(404, "not_found", "That photo is no longer here.");
  const bin = atob(row.data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  // A day, not forever: a listing that is taken down should stop being shown.
  return new Response(bytes, { headers: {
    "content-type": "image/jpeg", "cache-control": "public, max-age=86400",
    "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'" } });
}

function cleanTrades(v) {
  if (typeof v !== "boolean") throw new HttpError(400, "trades", "Choose whether you accept trades or want cash only.");
  return v ? 1 : 0;
}

// Put a card from your collection up for sale: a photo, a price, and cash only or trades too.
async function addListing(request, env, me) {
  const body = await readJson(request, MAX_PHOTO + MAX_THUMB + 2000);
  const entry = await q(env, `SELECT id, card_id FROM collection WHERE id = ? AND user_id = ?`, Number(body.collectionId) || 0, me.id).first();
  if (!entry) throw new HttpError(404, "not_found", "That card is not in your collection.");
  const price = cleanPrice(body.price);
  const trades = cleanTrades(body.trades);
  const full = cleanPhoto(body.photo, MAX_PHOTO, "photo");
  const thumb = cleanPhoto(body.thumb, MAX_THUMB, "photo");
  await limit(env, `list:${me.id}`, 3600, 40);
  const [count, existing] = await env.DB.batch([
    q(env, `SELECT COUNT(*) n FROM listings WHERE user_id = ?`, me.id),
    q(env, `SELECT id FROM listings WHERE collection_id = ?`, entry.id),
  ]);
  if (existing.results.length) throw new HttpError(409, "listed", "That card is already listed. Edit its listing instead.");
  if (count.results[0].n >= MAX_LISTINGS) throw new HttpError(400, "full", `You can have up to ${MAX_LISTINGS} cards listed at a time.`);
  await env.DB.batch([
    q(env, `INSERT INTO listings (user_id, collection_id, card_id, price_cents, trades, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)`,
      me.id, entry.id, entry.card_id, price, trades, now()),
    q(env, `INSERT INTO listing_photos (listing_id, full, thumb) VALUES ((SELECT id FROM listings WHERE collection_id = ?), ?, ?)`, entry.id, full, thumb),
  ]);
  const row = await q(env, `SELECT id FROM listings WHERE collection_id = ?`, entry.id).first();
  // Tell everyone who has this card on their Looking to buy list that it is now for sale.
  await q(env,
    `INSERT INTO alerts (user_id, kind, card_id, actor_id, listing_id, created_at)
     SELECT w.user_id, 'listed', w.card_id, ?1, ?4, ?3 FROM buying w
      WHERE w.card_id = ?2 AND w.user_id <> ?1 AND ${NO_BLOCK("?1", "w.user_id")} AND ${ALERT_NEW("listed")}
      LIMIT 2000`, me.id, entry.card_id, now(), row.id).run();
  return json({ ok: true, id: row.id });
}

async function editListing(request, env, me, idRaw) {
  const body = await readJson(request, MAX_PHOTO + MAX_THUMB + 2000);
  const l = await q(env, `SELECT id, price_cents, trades FROM listings WHERE id = ? AND user_id = ?`, listingId(idRaw), me.id).first();
  if (!l) throw new HttpError(404, "not_found", "That listing no longer exists.");
  const price = "price" in body ? cleanPrice(body.price) : l.price_cents;
  const trades = "trades" in body ? cleanTrades(body.trades) : l.trades;
  await limit(env, `list:${me.id}`, 3600, 40);
  const steps = [q(env, `UPDATE listings SET price_cents = ?, trades = ?, updated_at = ? WHERE id = ?`, price, trades, now(), l.id)];
  if ("photo" in body) {
    steps.push(q(env, `UPDATE listing_photos SET full = ?, thumb = ? WHERE listing_id = ?`,
      cleanPhoto(body.photo, MAX_PHOTO, "photo"), cleanPhoto(body.thumb, MAX_THUMB, "photo"), l.id));
    steps.push(q(env, `UPDATE listings SET photo_v = photo_v + 1 WHERE id = ?`, l.id));
  }
  await env.DB.batch(steps);
  return json({ ok: true });
}

// The seller takes their listing down. The site's keepers can take down any listing.
async function removeListing(env, me, idRaw) {
  const l = await q(env, `SELECT id, user_id FROM listings WHERE id = ?`, listingId(idRaw)).first();
  if (!l || (l.user_id !== me.id && !isAdmin(env, me.username))) throw new HttpError(404, "not_found", "That listing no longer exists.");
  await env.DB.batch(dropListings(env, `l.id = ?1`, l.id));
  return json({ ok: true });
}

// "I'm interested": sends the seller a chat request about their listing. The
// buyer has said yes by asking; a chat opens only if the seller accepts.
async function askAboutListing(env, me, idRaw) {
  const l = await q(env, `SELECT id, user_id, card_id FROM listings WHERE id = ?`, listingId(idRaw)).first();
  const gone = new HttpError(404, "not_found", "That listing is no longer available.");
  if (!l) throw gone;
  if (l.user_id === me.id) throw new HttpError(400, "own_listing", "This is your own listing.");
  if (await blockedEitherWay(env, me.id, l.user_id)) throw gone;
  await limit(env, `ask:${me.id}`, 86400, 100);
  const [lo, hi] = pair(me.id, l.user_id);
  const [chat, match] = await env.DB.batch([
    q(env, `SELECT id FROM chats WHERE user_lo = ? AND user_hi = ?`, lo, hi),
    q(env, `SELECT id, wisher_status, owner_status, listing_id FROM matches WHERE wisher_id = ? AND owner_id = ? AND card_id = ?`, me.id, l.user_id, l.card_id),
  ]);
  const m = match.results[0];
  const connected = m && m.wisher_status === "accepted" && m.owner_status === "accepted";
  if (chat.results.length) {
    // These two already agreed to talk: no new request is needed, just note the card in their chat.
    if (!connected) {
      await q(env,
        `INSERT INTO matches (wisher_id, owner_id, card_id, wisher_status, owner_status, listing_id, created_at, updated_at)
         VALUES (?1, ?2, ?3, 'accepted', 'accepted', ?4, ?5, ?5)
         ON CONFLICT(wisher_id, owner_id, card_id) DO UPDATE SET wisher_status = 'accepted', owner_status = 'accepted', listing_id = ?4, updated_at = ?5`,
        me.id, l.user_id, l.card_id, l.id, now()).run();
      await openChat(env, me.id, l.user_id, l.card_id);
    }
    return json({ ok: true, state: "chat", chatId: chat.results[0].id });
  }
  if (m && m.owner_status === "declined" && m.listing_id === l.id) {
    return json({ ok: true, state: "sent" });   // the seller already said no to this listing: a "no" stays a "no", quietly
  }
  const ownerAccepted = m && m.owner_status === "accepted";   // the seller had already accepted an earlier request about this card
  await q(env,
    `INSERT INTO matches (wisher_id, owner_id, card_id, wisher_status, owner_status, listing_id, created_at, updated_at)
     VALUES (?1, ?2, ?3, 'accepted', 'pending', ?4, ?5, ?5)
     ON CONFLICT(wisher_id, owner_id, card_id) DO UPDATE SET wisher_status = 'accepted',
       owner_status = CASE WHEN owner_status = 'declined' THEN 'pending' ELSE owner_status END, listing_id = ?4, updated_at = ?5`,
    me.id, l.user_id, l.card_id, l.id, now()).run();
  if (ownerAccepted) return json({ ok: true, state: "chat", chatId: await openChat(env, me.id, l.user_id, l.card_id) });
  return json({ ok: true, state: "sent" });
}

// The buyer changes their mind before the seller has answered.
async function cancelAsk(env, me, idRaw) {
  const l = await q(env, `SELECT id, user_id, card_id FROM listings WHERE id = ?`, listingId(idRaw)).first();
  if (l) {
    await q(env,
      `DELETE FROM matches WHERE wisher_id = ? AND owner_id = ? AND card_id = ? AND owner_status = 'pending'`, me.id, l.user_id, l.card_id).run();
  }
  return json({ ok: true });
}

// ------------------------------------------------------------------- chat --

async function myChat(env, me, idRaw) {
  const c = await q(env, `SELECT id, user_lo, user_hi FROM chats WHERE id = ?`, Number(idRaw) || 0).first();
  if (!c || (c.user_lo !== me.id && c.user_hi !== me.id)) throw new HttpError(404, "not_found", "That chat does not exist.");
  c.otherId = c.user_lo === me.id ? c.user_hi : c.user_lo;
  return c;
}

async function listChats(env, me) {
  const r = await q(env,
    `SELECT c.id, u.username other,
            (SELECT body FROM messages x WHERE x.chat_id = c.id ORDER BY x.id DESC LIMIT 1) last_body,
            (SELECT kind FROM messages x WHERE x.chat_id = c.id ORDER BY x.id DESC LIMIT 1) last_kind,
            (SELECT created_at FROM messages x WHERE x.chat_id = c.id ORDER BY x.id DESC LIMIT 1) last_at,
            (SELECT COUNT(*) FROM messages mm WHERE mm.chat_id = c.id AND (mm.sender_id IS NULL OR mm.sender_id <> ?1)
                AND mm.id > COALESCE((SELECT last_read_id FROM chat_reads r WHERE r.chat_id = c.id AND r.user_id = ?1), 0)) unread,
            EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = c.user_lo AND b.blocked_id = c.user_hi)
                                              OR (b.blocker_id = c.user_hi AND b.blocked_id = c.user_lo)) blocked
       FROM chats c JOIN users u ON u.id = CASE WHEN c.user_lo = ?1 THEN c.user_hi ELSE c.user_lo END
      WHERE c.user_lo = ?1 OR c.user_hi = ?1
      ORDER BY last_at DESC, c.id DESC`, me.id).all();
  return json({ items: r.results.map(c => ({
    id: c.id, other: c.other, unread: c.unread, blocked: !!c.blocked,
    last: c.last_at ? { kind: c.last_kind, body: c.last_body, at: c.last_at } : null })) });
}

async function listMessages(env, me, idRaw, url) {
  const c = await myChat(env, me, idRaw);
  const after = Number(url.searchParams.get("after")) || 0;
  const [msgs, other, blocked] = await env.DB.batch([
    q(env, `SELECT id, sender_id, kind, body, created_at FROM messages WHERE chat_id = ? AND id > ? ORDER BY id LIMIT 500`, c.id, after),
    q(env, `SELECT username, (is_public = 1 OR ${FRIENDS("?1", "?2")}) visible FROM users WHERE id = ?1`, c.otherId, me.id),
    q(env, `SELECT blocker_id FROM blocks WHERE (blocker_id = ?1 AND blocked_id = ?2) OR (blocker_id = ?2 AND blocked_id = ?1)`, me.id, c.otherId),
  ]);
  const list = msgs.results;
  if (list.length) {
    await q(env,
      `INSERT INTO chat_reads (chat_id, user_id, last_read_id) VALUES (?1, ?2, ?3)
         ON CONFLICT(chat_id, user_id) DO UPDATE SET last_read_id = MAX(last_read_id, ?3)`, c.id, me.id, list[list.length - 1].id).run();
  }
  return json({
    other: other.results[0] ? other.results[0].username : null,
    otherVisible: !!(other.results[0] && other.results[0].visible),
    blocked: blocked.results.length > 0,
    blockedByMe: blocked.results.some(b => b.blocker_id === me.id),
    messages: list.map(m => ({ id: m.id, kind: m.kind, mine: m.sender_id === me.id, body: m.body, at: m.created_at })),
  });
}

async function sendMessage(request, env, me, idRaw) {
  const c = await myChat(env, me, idRaw);
  const body = await readJson(request);
  const text = String(body.body ?? "").replace(/\r\n?/g, "\n").trim();
  if (!text) throw new HttpError(400, "empty", "Write a message first.");
  if (text.length > MAX_MESSAGE) throw new HttpError(400, "too_long", `Messages can be up to ${MAX_MESSAGE} characters.`);
  if (await blockedEitherWay(env, me.id, c.otherId)) throw new HttpError(403, "blocked", "You can no longer message each other.");
  await limit(env, `msg:${me.id}`, 60, 20);
  const r = await q(env, `INSERT INTO messages (chat_id, sender_id, kind, body, created_at) VALUES (?, ?, 'text', ?, ?)`, c.id, me.id, text, now()).run();
  await q(env,
    `INSERT INTO chat_reads (chat_id, user_id, last_read_id) VALUES (?1, ?2, ?3)
       ON CONFLICT(chat_id, user_id) DO UPDATE SET last_read_id = MAX(last_read_id, ?3)`, c.id, me.id, r.meta.last_row_id).run();
  return json({ ok: true, id: r.meta.last_row_id });
}

// ------------------------------------------------------ profiles + friends --

async function searchUsers(env, me, term) {
  const s = String(term).trim();
  if (!/^[A-Za-z0-9_]{2,20}$/.test(s)) return json({ items: [] });
  await limit(env, `search:${me.id}`, 60, 40);
  // Underscore is a LIKE wildcard, so escape it; usernames have no % or backslash.
  const r = await q(env,
    `SELECT u.username, u.beta_tester FROM users u
      WHERE u.is_public = 1 AND u.id <> ?1 AND u.username LIKE ?2 ESCAPE '\\' AND ${NO_BLOCK("u.id", "?1")}
      ORDER BY LENGTH(u.username), u.username LIMIT 20`, me.id, s.replace(/_/g, "\\_") + "%").all();
  return json({ items: r.results.map(u => ({ username: u.username, betaTester: !!u.beta_tester })) });
}

async function getProfile(env, me, username) {
  const u = await userByName(env, username);
  const hidden = new HttpError(404, "not_found", "No public profile by that name.");
  if (!u) throw hidden;
  const self = u.id === me.id;
  if (!self && await blockedEitherWay(env, me.id, u.id)) throw hidden;
  const [lo, hi] = pair(me.id, u.id);
  const f = self ? null : await q(env, `SELECT requested_by, status FROM friendships WHERE user_lo = ? AND user_hi = ?`, lo, hi).first();
  const friends = !!f && f.status === "accepted";
  // A private account is visible only to its owner, its friends, and someone it has sent a friend request to.
  const invitedMe = !!f && f.status === "pending" && f.requested_by === u.id;
  if (!self && !u.is_public && !friends && !invitedMe) throw hidden;
  const relation = self ? "self" : friends ? "friends" : !f ? "none" : f.requested_by === me.id ? "requested" : "invited";
  const out = { ...publicUser(u), relation, wishlist: null, buying: null, collection: null };
  if (self || u.is_public || friends) {
    const [w, b, c] = await env.DB.batch([
      q(env, `SELECT card_id FROM wishlist WHERE user_id = ? ORDER BY position, created_at DESC, card_id`, u.id),
      q(env, `SELECT card_id FROM buying WHERE user_id = ? ORDER BY position, created_at DESC, card_id`, u.id),
      q(env, `${OWNED} WHERE c.user_id = ? ORDER BY c.position, c.created_at DESC, c.id DESC`, u.id),
    ]);
    out.wishlist = w.results.map(x => x.card_id);
    out.buying = b.results.map(x => x.card_id);
    out.collection = c.results.map(x => ({ cardId: x.card_id, grader: x.grader, grade: x.grade,
      listing: x.listing_id ? { id: x.listing_id, price: x.price_cents, trades: !!x.trades } : null }));
  } else {
    out.instagram = ""; out.refsUrl = "";
  }
  return json(out);
}

async function listFriends(env, me) {
  const r = await q(env,
    `SELECT u.username, u.beta_tester, f.status, f.requested_by FROM friendships f
       JOIN users u ON u.id = CASE WHEN f.user_lo = ?1 THEN f.user_hi ELSE f.user_lo END
      WHERE (f.user_lo = ?1 OR f.user_hi = ?1) AND ${NO_BLOCK("f.user_lo", "f.user_hi")}
      ORDER BY u.username`, me.id).all();
  const out = { friends: [], incoming: [], outgoing: [] };
  for (const f of r.results) {
    const who = { username: f.username, betaTester: !!f.beta_tester };
    if (f.status === "accepted") out.friends.push(who);
    else if (f.requested_by === me.id) out.outgoing.push(who);
    else out.incoming.push(who);
  }
  return json(out);
}

async function requestFriend(request, env, me) {
  const body = await readJson(request);
  const u = await userByName(env, body.username);
  const hidden = new HttpError(404, "not_found", "No public profile by that name.");
  if (!u || u.id === me.id || await blockedEitherWay(env, me.id, u.id)) throw hidden;
  const [lo, hi] = pair(me.id, u.id);
  const f = await q(env, `SELECT requested_by, status FROM friendships WHERE user_lo = ? AND user_hi = ?`, lo, hi).first();
  if (f) {
    if (f.status === "pending" && f.requested_by === u.id) {   // they already asked: this is a yes
      await q(env, `UPDATE friendships SET status = 'accepted' WHERE user_lo = ? AND user_hi = ?`, lo, hi).run();
      await offerBetween(env, me.id, u.id);
      return json({ ok: true, relation: "friends" });
    }
    return json({ ok: true, relation: f.status === "accepted" ? "friends" : "requested" });
  }
  if (!u.is_public) throw hidden;   // private accounts can only be befriended when they ask first
  await limit(env, `friend:${me.id}`, 86400, 40);
  await q(env, `INSERT INTO friendships (user_lo, user_hi, requested_by, status, created_at) VALUES (?, ?, ?, 'pending', ?)`, lo, hi, me.id, now()).run();
  return json({ ok: true, relation: "requested" });
}

async function answerFriend(request, env, me, username) {
  const body = await readJson(request);
  const u = await userByName(env, username);
  if (!u || u.id === me.id) throw new HttpError(404, "not_found", "No friend request from that name.");
  const [lo, hi] = pair(me.id, u.id);
  const f = await q(env, `SELECT requested_by, status FROM friendships WHERE user_lo = ? AND user_hi = ?`, lo, hi).first();
  if (!f) throw new HttpError(404, "not_found", "No friend request from that name.");
  if (body.action === "accept") {
    if (f.status !== "pending" || f.requested_by === me.id) throw new HttpError(400, "bad_action", "There is no request from them to accept.");
    await q(env, `UPDATE friendships SET status = 'accepted' WHERE user_lo = ? AND user_hi = ?`, lo, hi).run();
    await offerBetween(env, me.id, u.id);
    return json({ ok: true, relation: "friends" });
  }
  if (body.action === "decline" || body.action === "remove") {
    await q(env, `DELETE FROM friendships WHERE user_lo = ? AND user_hi = ?`, lo, hi).run();
    await withdrawMatches(env, me.id, u.id);   // no longer friends: requests that relied on it are withdrawn
    return json({ ok: true, relation: "none" });
  }
  throw new HttpError(400, "bad_action", "Choose accept, decline or remove.");
}

// -------------------------------------------------------- blocks + reports --

async function listBlocks(env, me) {
  const r = await q(env, `SELECT u.username FROM blocks b JOIN users u ON u.id = b.blocked_id WHERE b.blocker_id = ? ORDER BY u.username`, me.id).all();
  return json({ items: r.results.map(u => ({ username: u.username })) });
}

async function addBlock(request, env, me) {
  const body = await readJson(request);
  const u = await userByName(env, body.username);
  if (!u || u.id === me.id) throw new HttpError(404, "not_found", "No account by that name.");
  const [lo, hi] = pair(me.id, u.id);
  await env.DB.batch([
    q(env, `INSERT OR IGNORE INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)`, me.id, u.id, now()),
    q(env, `DELETE FROM friendships WHERE user_lo = ? AND user_hi = ?`, lo, hi),
    q(env, `DELETE FROM matches WHERE ((wisher_id = ?1 AND owner_id = ?2) OR (wisher_id = ?2 AND owner_id = ?1))
              AND NOT (wisher_status = 'accepted' AND owner_status = 'accepted')`, me.id, u.id),
  ]);
  return json({ ok: true });
}

async function removeBlock(env, me, username) {
  const u = await userByName(env, username);
  if (u) await q(env, `DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?`, me.id, u.id).run();
  return json({ ok: true });
}

async function addReport(request, env, me) {
  const body = await readJson(request);
  const u = await userByName(env, body.username);
  if (!u || u.id === me.id) throw new HttpError(404, "not_found", "No account by that name.");
  const reason = String(body.reason ?? "").trim().slice(0, 1000);
  if (reason.length < 5) throw new HttpError(400, "reason", "Say briefly what happened.");
  let chatId = null;
  if (body.chatId) {
    const c = await myChat(env, me, body.chatId);
    if (c.otherId !== u.id) throw new HttpError(400, "bad_chat", "That chat is not with this person.");
    chatId = c.id;
  }
  let reportedListing = null;
  if (body.listingId) {
    const l = await q(env, `SELECT id FROM listings WHERE id = ? AND user_id = ?`, listingId(body.listingId), u.id).first();
    if (!l) throw new HttpError(400, "bad_listing", "That listing is no longer there.");
    reportedListing = l.id;
  }
  await limit(env, `report:${me.id}`, 86400, 20);
  await q(env, `INSERT INTO reports (reporter_id, reported_id, reported_name, chat_id, reason, created_at, listing_id) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    me.id, u.id, u.username, chatId, reason, now(), reportedListing).run();
  return json({ ok: true });
}

// Reports are read by the site's keepers (usernames listed in ADMIN_USERNAMES).
// A report that names a chat includes that conversation, as the privacy page says.
async function adminReports(env, me) {
  if (!isAdmin(env, me.username)) throw new HttpError(404, "not_found", "There is nothing at that address.");
  const r = await q(env,
    `SELECT r.id, r.reason, r.created_at, r.chat_id, r.reported_name, ur.username reporter,
            r.listing_id, l.id live_listing, l.card_id, l.price_cents, l.photo_v
       FROM reports r LEFT JOIN users ur ON ur.id = r.reporter_id LEFT JOIN listings l ON l.id = r.listing_id
      WHERE r.resolved = 0 ORDER BY r.id DESC LIMIT 100`).all();
  const items = [];
  for (const rep of r.results) {
    let messages = [];
    if (rep.chat_id) {
      const m = await q(env,
        `SELECT m.kind, m.body, m.created_at, u.username sender FROM messages m LEFT JOIN users u ON u.id = m.sender_id
          WHERE m.chat_id = ? ORDER BY m.id DESC LIMIT 60`, rep.chat_id).all();
      messages = m.results.reverse().map(x => ({ kind: x.kind, sender: x.sender, body: x.body, at: x.created_at }));
    }
    // A reported listing: shown with its photo while it is still up, so it can be taken down.
    const listing = !rep.listing_id ? null : rep.live_listing
      ? { id: rep.live_listing, cardId: rep.card_id, price: rep.price_cents, v: rep.photo_v } : { removed: true };
    items.push({ id: rep.id, reporter: rep.reporter, reported: rep.reported_name, reason: rep.reason, at: rep.created_at, messages, listing });
  }
  return json({ items });
}
