# Switching accounts on

The accounts code ships switched off. Until the pieces below exist, the Account
page says "Accounts are not switched on yet" and the rest of the site is
unaffected. Each piece is needed twice: once for preview builds, once for the
live site, so that testing never touches real members' data.

Nothing in this file is secret. Secrets are entered in Cloudflare by the site
owner and never committed.

## 1. Database (Cloudflare D1)

Cloudflare dashboard → Storage & Databases → D1 → Create database.

- `logpose-accounts` for the live site
- `logpose-accounts-preview` for previews

Each has a Database ID. Those two IDs go into `wrangler.jsonc`:

```jsonc
"d1_databases": [
  { "binding": "DB", "database_name": "logpose-accounts", "database_id": "<live id>" }
],
"vars": { "TURNSTILE_SITE_KEY": "<site key>", "ADMIN_USERNAMES": "<your username>" },
"previews": {
  "d1_databases": [
    { "binding": "DB", "database_name": "logpose-accounts-preview", "database_id": "<preview id>" }
  ],
  "vars": { "TURNSTILE_SITE_KEY": "<site key>", "ADMIN_USERNAMES": "<your username>" }
}
```

The tables are created automatically on the first request; there is no
migration step.

## 2. Captcha (Cloudflare Turnstile)

Cloudflare dashboard → Turnstile → Add widget. Mode: Managed. Hostnames:
`logpose.cards` and `alpinekicks0.workers.dev` (covers preview addresses).

- Site key: public, goes in `wrangler.jsonc` as `TURNSTILE_SITE_KEY`.
- Secret key: goes in Cloudflare as the secret `TURNSTILE_SECRET`.

## 3. Sign in with Google

Google Cloud console → APIs & Services → Credentials → Create credentials →
OAuth client ID → Web application. Authorised redirect URIs:

- `https://logpose.cards/api/auth/google/callback`
- `https://<preview host>/api/auth/google/callback`

On the consent screen: user type External, app name Log Pose, and publish it
(the only scope used is `openid`, which needs no Google review).

`GOOGLE_CLIENT_ID` goes in `wrangler.jsonc`; `GOOGLE_CLIENT_SECRET` is a secret.

## 4. Sign in with Discord

discord.com/developers/applications → New Application → OAuth2 → Redirects:

- `https://logpose.cards/api/auth/discord/callback`
- `https://<preview host>/api/auth/discord/callback`

`DISCORD_CLIENT_ID` goes in `wrangler.jsonc`; `DISCORD_CLIENT_SECRET` is a secret.

Either provider can be left out; the sign-in page only shows the ones that
have both values set.

## 5. Entering the secrets

Live site: Cloudflare dashboard → Workers & Pages → logpose → Settings →
Variables and secrets → Add → type Secret. Secrets entered there survive
deploys.

- `TURNSTILE_SECRET`
- `GOOGLE_CLIENT_SECRET`
- `DISCORD_CLIENT_SECRET` (only if Discord sign-in is set up)

The matching public values (`TURNSTILE_SITE_KEY`, `GOOGLE_CLIENT_ID`,
`DISCORD_CLIENT_ID`) are not secret and live in `wrangler.jsonc` under `vars`,
once at the top level for the live site and once under `previews`.

Previews do not inherit the live site's secrets. A preview gets them from its
own build settings: open the preview in the dashboard → Settings → Builds →
Variables and secrets, add the same names as type Secret, and make sure its
Preview command is

```
npx wrangler preview && if [ -f tools/preview_secrets.sh ]; then bash tools/preview_secrets.sh; fi
```

`tools/preview_secrets.sh` copies those build secrets onto the preview after
each preview build. (This route exists because the dashboard could not add
runtime secrets while the live Worker was static files only. New previews can
also be given secrets with `npx wrangler preview secret put <NAME> --name <preview>`.)

## 6. Reading reports

Members can report an account or a chat. Reports appear in a Reports tab in
the Account section for the usernames listed in `ADMIN_USERNAMES`
(comma-separated). Create your own account first, then list its username.

## 7. Listings and the Marketplace

Members can list a card from their collection for sale. Nothing extra needs setting up: listings and their
photos are stored in the same D1 database (tables `listings` and `listing_photos`).

- Photos are shrunk in the member's browser before upload, to roughly 150–250 KB each plus a small thumbnail.
  D1's free plan holds 500 MB per database, which is room for about 2,000 listings. If the Marketplace
  outgrows that, move photos to Cloudflare R2 (the Worker's `listingPhoto` and `addListing` are the two
  places that touch them).
- Each member can have up to 50 listings at a time (`MAX_LISTINGS` in `worker/index.js`).
- A reported listing shows in the Reports tab with its photo and a "Take listing down" button. A keeper can
  also take down any listing from the Marketplace or a card page.
- `/api/` is disallowed in `robots.txt`, so search engines do not crawl listing data or photos.

## Testing locally

```
node tools/test_accounts.mjs      # API checks against an in-memory database
node tools/dev_server.mjs 8787    # the whole site with stand-in sign-in and captcha
```
