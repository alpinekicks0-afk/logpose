#!/usr/bin/env bash
# Runs in Cloudflare's build container right after `wrangler preview`, for
# preview builds only (it is not part of the live site's deploy).
#
# Cloudflare's dashboard cannot add runtime secrets to a Worker whose live
# version is static files only, and that includes its previews. So the sign-in
# and captcha secrets are entered once as *build* secrets (Settings > Builds >
# Previews Base > Variables and secrets) and this script copies them onto the
# preview being built. The values are piped straight to wrangler and are never
# printed. Once the live Worker has code of its own, the secrets can be entered
# in the dashboard directly and this script can go.
set -u
branch="${WORKERS_CI_BRANCH:-}"
if [ -z "$branch" ]; then echo "preview_secrets: not a Cloudflare preview build, nothing to do"; exit 0; fi
name="$(printf '%s' "$branch" | tr 'A-Z' 'a-z' | tr -c 'a-z0-9\n' '-')"
status=0
# TEMPORARY canary: prove the put/delete commands work in this container. Removed in the next commit.
echo "canary: put"; printf 'canary-value' | npx wrangler preview secret put LP_CANARY --name "$name"; echo "canary: put exit $?"
echo "canary: delete"; npx wrangler preview secret delete LP_CANARY --name "$name" </dev/null; echo "canary: delete exit $?"
for key in TURNSTILE_SECRET GOOGLE_CLIENT_SECRET DISCORD_CLIENT_SECRET; do
  value="${!key:-}"
  if [ -z "$value" ]; then echo "preview_secrets: $key is not among the build secrets, skipped"; continue; fi
  if printf '%s' "$value" | npx wrangler preview secret put "$key" --name "$name" >/dev/null; then
    echo "preview_secrets: $key set on preview '$name'"
  else
    echo "preview_secrets: could not set $key on preview '$name'"; status=1
  fi
done
exit $status
