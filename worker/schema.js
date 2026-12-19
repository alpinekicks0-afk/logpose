// Database schema for accounts. The Worker creates anything missing on its
// first request, so no separate migration step is needed for a new database.
// Add new statements at the end; every statement must be safe to run twice.

export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     username TEXT NOT NULL UNIQUE COLLATE NOCASE,
     is_public INTEGER NOT NULL DEFAULT 0,
     instagram TEXT NOT NULL DEFAULT '',
     refs_url TEXT NOT NULL DEFAULT '',
     created_at INTEGER NOT NULL,
     beta_tester INTEGER NOT NULL DEFAULT 0, stacking INTEGER NOT NULL DEFAULT 0, bio TEXT NOT NULL DEFAULT '')`,
  // Sign-in identities. Only the provider's opaque account id is kept: no
  // email address, name or avatar is requested or stored.
  `CREATE TABLE IF NOT EXISTS identities (
     provider TEXT NOT NULL, provider_id TEXT NOT NULL, user_id INTEGER NOT NULL,
     PRIMARY KEY (provider, provider_id))`,
  `CREATE INDEX IF NOT EXISTS identities_user ON identities(user_id)`,
  `CREATE TABLE IF NOT EXISTS sessions (
     token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL,
     created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id)`,
  `CREATE TABLE IF NOT EXISTS pending_signups (
     token_hash TEXT PRIMARY KEY, provider TEXT NOT NULL, provider_id TEXT NOT NULL,
     expires_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS wishlist (
     user_id INTEGER NOT NULL, card_id TEXT NOT NULL, created_at INTEGER NOT NULL,
     position INTEGER NOT NULL DEFAULT 0,
     PRIMARY KEY (user_id, card_id))`,
  `CREATE INDEX IF NOT EXISTS wishlist_card ON wishlist(card_id)`,
  // "Looking to buy": the list that raises chat requests with collectors who own the card.
  `CREATE TABLE IF NOT EXISTS buying (
     user_id INTEGER NOT NULL, card_id TEXT NOT NULL, created_at INTEGER NOT NULL,
     position INTEGER NOT NULL DEFAULT 0,
     PRIMARY KEY (user_id, card_id))`,
  `CREATE INDEX IF NOT EXISTS buying_card ON buying(card_id)`,
  // One-time changes that are not tied to a new column are recorded here.
  `CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL DEFAULT '')`,
  `CREATE TABLE IF NOT EXISTS collection (
     id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, card_id TEXT NOT NULL,
     grader TEXT NOT NULL, grade TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL,
     position INTEGER NOT NULL DEFAULT 0)`,
  `CREATE INDEX IF NOT EXISTS collection_user ON collection(user_id)`,
  `CREATE INDEX IF NOT EXISTS collection_card ON collection(card_id)`,
  // One row per (wisher, owner, card). Each side accepts or declines on its own.
  `CREATE TABLE IF NOT EXISTS matches (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     wisher_id INTEGER NOT NULL, owner_id INTEGER NOT NULL, card_id TEXT NOT NULL,
     wisher_status TEXT NOT NULL DEFAULT 'pending', owner_status TEXT NOT NULL DEFAULT 'pending',
     created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
     listing_id INTEGER,
     UNIQUE (wisher_id, owner_id, card_id))`,
  `CREATE INDEX IF NOT EXISTS matches_owner ON matches(owner_id)`,
  // One chat per pair of people, however many cards connected them.
  `CREATE TABLE IF NOT EXISTS chats (
     id INTEGER PRIMARY KEY AUTOINCREMENT, user_lo INTEGER NOT NULL, user_hi INTEGER NOT NULL,
     created_at INTEGER NOT NULL, UNIQUE (user_lo, user_hi))`,
  `CREATE INDEX IF NOT EXISTS chats_hi ON chats(user_hi)`,
  `CREATE TABLE IF NOT EXISTS messages (
     id INTEGER PRIMARY KEY AUTOINCREMENT, chat_id INTEGER NOT NULL, sender_id INTEGER,
     kind TEXT NOT NULL DEFAULT 'text', body TEXT NOT NULL, created_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS messages_chat ON messages(chat_id, id)`,
  `CREATE TABLE IF NOT EXISTS chat_reads (
     chat_id INTEGER NOT NULL, user_id INTEGER NOT NULL, last_read_id INTEGER NOT NULL DEFAULT 0,
     PRIMARY KEY (chat_id, user_id))`,
  `CREATE TABLE IF NOT EXISTS friendships (
     user_lo INTEGER NOT NULL, user_hi INTEGER NOT NULL, requested_by INTEGER NOT NULL,
     status TEXT NOT NULL DEFAULT 'pending', created_at INTEGER NOT NULL,
     PRIMARY KEY (user_lo, user_hi))`,
  `CREATE INDEX IF NOT EXISTS friendships_hi ON friendships(user_hi)`,
  `CREATE TABLE IF NOT EXISTS blocks (
     blocker_id INTEGER NOT NULL, blocked_id INTEGER NOT NULL, created_at INTEGER NOT NULL,
     PRIMARY KEY (blocker_id, blocked_id))`,
  `CREATE INDEX IF NOT EXISTS blocks_blocked ON blocks(blocked_id)`,
  `CREATE TABLE IF NOT EXISTS reports (
     id INTEGER PRIMARY KEY AUTOINCREMENT, reporter_id INTEGER, reported_id INTEGER,
     reported_name TEXT NOT NULL DEFAULT '', chat_id INTEGER, reason TEXT NOT NULL,
     created_at INTEGER NOT NULL, resolved INTEGER NOT NULL DEFAULT 0, listing_id INTEGER)`,
  `CREATE TABLE IF NOT EXISTS rate (k TEXT PRIMARY KEY, w INTEGER NOT NULL, n INTEGER NOT NULL)`,
  // A card from someone's collection offered for sale. One listing per collection
  // entry; the grade is read from that entry. Prices are US cents.
  `CREATE TABLE IF NOT EXISTS listings (
     id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL,
     collection_id INTEGER NOT NULL UNIQUE, card_id TEXT NOT NULL,
     price_cents INTEGER NOT NULL, trades INTEGER NOT NULL DEFAULT 0,
     photo_v INTEGER NOT NULL DEFAULT 1,
     created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS listings_card ON listings(card_id)`,
  `CREATE INDEX IF NOT EXISTS listings_user ON listings(user_id)`,
  // Something a member is told about a card on their Looking to buy list:
  // 'owned' = a collector they can be matched with added it to their collection,
  // 'listed' = someone listed it for sale. actor_id is that other member.
  `CREATE TABLE IF NOT EXISTS alerts (
     id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, kind TEXT NOT NULL,
     card_id TEXT NOT NULL, actor_id INTEGER NOT NULL, listing_id INTEGER,
     created_at INTEGER NOT NULL, seen INTEGER NOT NULL DEFAULT 0)`,
  `CREATE INDEX IF NOT EXISTS alerts_user ON alerts(user_id, id)`,
  // The seller's photo, kept apart from the listing so that reading listings
  // never loads it. Both sizes are JPEG, stored as base64 text.
  `CREATE TABLE IF NOT EXISTS listing_photos (
     listing_id INTEGER PRIMARY KEY, full TEXT NOT NULL, thumb TEXT NOT NULL)`,
  // Checklists a member tracks on the Sets tab. kind 'set' follows one of the
  // site's own sets (ref is its /event/<slug>/ address; its cards come from the
  // site, not from here). kind 'custom' is a folder the member named and filled.
  `CREATE TABLE IF NOT EXISTS folders (
     id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, kind TEXT NOT NULL,
     name TEXT NOT NULL DEFAULT '', ref TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS folders_user ON folders(user_id)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS folders_set ON folders(user_id, ref) WHERE kind = 'set'`,
  `CREATE TABLE IF NOT EXISTS folder_cards (
     folder_id INTEGER NOT NULL, card_id TEXT NOT NULL, created_at INTEGER NOT NULL,
     PRIMARY KEY (folder_id, card_id))`,
];

// Columns added to tables that already exist. Each entry runs once per
// database: it is skipped when its column is already there.
const MIGRATIONS = [
  {
    table: "users", column: "beta_tester",
    sql: [
      `ALTER TABLE users ADD COLUMN beta_tester INTEGER NOT NULL DEFAULT 0`,
      // The badge was introduced before launch, so everyone already here joined during the beta.
      `UPDATE users SET beta_tester = 1`,
    ],
  },
  // The order a member arranges their lists in. Lower comes first. Existing
  // rows keep the order they were shown in before: newest first.
  {
    table: "collection", column: "position",
    sql: [`ALTER TABLE collection ADD COLUMN position INTEGER NOT NULL DEFAULT 0`, `UPDATE collection SET position = -id`],
  },
  {
    table: "wishlist", column: "position",
    sql: [`ALTER TABLE wishlist ADD COLUMN position INTEGER NOT NULL DEFAULT 0`, `UPDATE wishlist SET position = -rowid`],
  },
  // A chat request that came from someone asking about a listing carries the listing's id.
  { table: "matches", column: "listing_id", sql: [`ALTER TABLE matches ADD COLUMN listing_id INTEGER`] },
  { table: "reports", column: "listing_id", sql: [`ALTER TABLE reports ADD COLUMN listing_id INTEGER`] },
  // Whether a member shows duplicate copies in their collection as one stack.
  { table: "users", column: "stacking", sql: [`ALTER TABLE users ADD COLUMN stacking INTEGER NOT NULL DEFAULT 0`] },
  // A short bio a member can write for their profile.
  { table: "users", column: "bio", sql: [`ALTER TABLE users ADD COLUMN bio TEXT NOT NULL DEFAULT ''`] },
];

// Changes that run once per database and are then recorded in the meta table.
// Each must be safe to run twice, in case a first attempt stops half way.
const ONCE = [
  {
    // Chat requests moved from the wishlist to "Looking to buy". Open requests
    // that came from a wishlist are withdrawn; chats both people accepted and
    // requests someone declined are left as they are.
    key: "requests_from_buying_list",
    sql: [
      `DELETE FROM matches
        WHERE wisher_status <> 'declined' AND owner_status <> 'declined'
          AND NOT (wisher_status = 'accepted' AND owner_status = 'accepted')
          AND NOT EXISTS (SELECT 1 FROM buying b WHERE b.user_id = matches.wisher_id AND b.card_id = matches.card_id)`,
    ],
  },
];

async function migrate(db) {
  const done = new Set((await db.prepare(`SELECT k FROM meta`).all()).results.map(r => r.k));
  for (const m of ONCE) {
    if (done.has(m.key)) continue;
    await db.batch([...m.sql.map(sql => db.prepare(sql)),
      db.prepare(`INSERT OR IGNORE INTO meta (k, v) VALUES (?, ?)`).bind(m.key, String(Math.floor(Date.now() / 1000)))]);
  }
  for (const m of MIGRATIONS) {
    const cols = await db.prepare(`PRAGMA table_info(${m.table})`).all();
    if (cols.results.some(c => c.name === m.column)) continue;
    try {
      await db.batch(m.sql.map(sql => db.prepare(sql)));
    } catch (err) {
      // Another request added it at the same moment; that is fine.
      if (!/duplicate column/i.test(String(err && err.message))) throw err;
    }
  }
}

let ready = null;

export function ensureSchema(db) {
  if (!ready) {
    ready = db.batch(SCHEMA.map(sql => db.prepare(sql))).then(() => migrate(db)).catch(err => {
      ready = null;
      throw err;
    });
  }
  return ready;
}

// For tests that start from a fresh database in the same process.
export function resetSchemaCache() {
  ready = null;
}
