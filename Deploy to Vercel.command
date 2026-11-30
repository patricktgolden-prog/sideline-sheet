#!/bin/zsh
# Double-click to put Sideline Sheet online with Vercel.
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
export NVM_DIR="$HOME/.nvm"; [ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"
v() { npx --yes vercel@latest "$@"; }

KEY=$(grep '^NEAR_API_KEY=' .env | head -1 | cut -d= -f2-)
CODE=$(cat .deploy-access-code.txt)
if [ -z "$KEY" ]; then echo "No NEAR_API_KEY in .env. Stopping."; exit 1; fi

echo "Step 1 of 4: Sign in to Vercel. If a browser page opens, sign in there and come back."
v whoami >/dev/null 2>&1 || v login || { echo "Sign-in didn't finish. Close this window and try again."; exit 1; }

echo "Step 2 of 4: Creating the Vercel project 'sideline-sheet'..."
v link --yes --project sideline-sheet || exit 1

echo "Step 3 of 4: Saving the NEAR key and access code on Vercel (never in the code)..."
for NAME in NEAR_API_KEY ACCESS_CODE; do v env rm $NAME production --yes >/dev/null 2>&1; done
printf %s "$KEY"  | v env add NEAR_API_KEY production >/dev/null || exit 1
printf %s "$CODE" | v env add ACCESS_CODE production >/dev/null || exit 1

echo "Step 4 of 4: Deploying..."
v deploy --prod --yes
echo ""
echo "Done. Your access code is: $CODE"
echo "Open the https://...vercel.app address above. You can close this window."
