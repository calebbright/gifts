#!/bin/bash
# Checks the Cloudflare API token before a deploy: it must reach the Bright Co account, the gift-list Worker and the
# gift-list D1 database. When something is missing it says what, in plain words, and how to fix it, instead of a
# bare Cloudflare error code later in the deploy.
# Usage: CLOUDFLARE_API_TOKEN=<token> scripts/check-cloudflare-token.sh
# Needs curl and jq. Prints no secret values.
set -uo pipefail

ACCOUNT=4720a0f8c12a2eedd510a9d67c733bd3   # Bright Co, as in wrangler.jsonc
DB=29eb3d0a-9395-4d83-97e1-ab9e318c7983    # gift-list D1 database, as in wrangler.jsonc
API=https://api.cloudflare.com/client/v4
problems=0

call() {
  curl -sS -H "Authorization: Bearer ${CLOUDFLARE_API_TOKEN}" "${API}$1" || echo '{"success":false,"errors":[{"code":0,"message":"no answer from the Cloudflare API"}]}'
}
ok() { jq -e '.success == true' >/dev/null 2>&1 <<<"$1"; }
errors() { jq -r '[.errors[]? | "\(.message) [code: \(.code)]"] | join("; ")' 2>/dev/null <<<"$1"; }

fix_steps() {
  cat <<'EOF'

How to fix it, in your web browser:
  1. Open https://dash.cloudflare.com/profile/api-tokens and sign in.
  2. Find the token "GitHub deploy: gifts", select ... at the end of its row, then Edit.
  3. Under Permissions, make sure these rows are there (add any missing row with + Add more):
       Account | Workers Scripts | Edit
       Account | D1              | Edit
       Zone    | Workers Routes  | Edit
  4. Under Account Resources, choose Include and Bright Co.
  5. Under Zone Resources, choose Include, Specific zone and brightco.au.
  6. Select Continue to summary, then Update Token.
  7. Open https://github.com/calebbright/gifts/actions/workflows/deploy.yml, select Run workflow, then the green
     Run workflow button.
If the token is not in the list at step 2, it was made while signed in as someone who cannot see Bright Co.
Make a new one with docs/SETUP.md section 1a and save it as the CLOUDFLARE_API_TOKEN secret (section 1b).
EOF
}

if [[ -z "${CLOUDFLARE_API_TOKEN:-}" ]]; then
  echo "The CLOUDFLARE_API_TOKEN secret is empty or missing."
  echo "Add it with docs/SETUP.md section 1b: https://github.com/calebbright/gifts/settings/secrets/actions"
  exit 1
fi

# 1. Is the token itself valid? (User tokens answer on /user/tokens/verify, account tokens on the account path.)
verify=$(call /user/tokens/verify)
ok "$verify" || verify=$(call "/accounts/${ACCOUNT}/tokens/verify")
if ok "$verify"; then
  echo "Token: valid, status $(jq -r '.result.status' <<<"$verify")"
else
  echo "Token: NOT valid. Cloudflare says: $(errors "$verify")"
  echo "The token may have been deleted, expired or pasted wrongly. Make a new one with docs/SETUP.md section 1a."
  exit 1
fi

# 2. Can it deploy Workers in Bright Co?
scripts=$(call "/accounts/${ACCOUNT}/workers/scripts")
if ok "$scripts"; then
  echo "Workers in Bright Co: OK"
else
  echo "Workers in Bright Co: NOT allowed. Cloudflare says: $(errors "$scripts")"
  echo "  The token needs Account | Workers Scripts | Edit, with Bright Co under Account Resources."
  problems=$((problems + 1))
fi

# 3. Can it reach the gift-list D1 database?
d1=$(call "/accounts/${ACCOUNT}/d1/database/${DB}")
if ok "$d1"; then
  echo "D1 database gift-list: OK"
else
  echo "D1 database gift-list: NOT allowed. Cloudflare says: $(errors "$d1")"
  echo "  The token needs Account | D1 | Edit. The Edit Cloudflare Workers template does not include it."
  problems=$((problems + 1))
fi

if ((problems > 0)); then
  accounts=$(call "/accounts?per_page=50")
  if ok "$accounts"; then
    echo
    echo "Accounts this token can reach:"
    jq -r '.result[] | "  - \(.name) (\(.id))"' <<<"$accounts"
    jq -e --arg id "$ACCOUNT" '[.result[].id] | index($id)' >/dev/null <<<"$accounts" \
      || echo "  Bright Co (${ACCOUNT}) is NOT in this list."
  fi
  fix_steps
  exit 1
fi
echo "The token can deploy the present list."
