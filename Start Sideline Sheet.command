#!/bin/zsh
# Double-click to run Sideline Sheet on this Mac. Close this window to stop it.
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
export NVM_DIR="$HOME/.nvm"; [ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"
# Stop anything already using port 8787 (like the old version).
OLD=$(lsof -ti :8787 2>/dev/null); [ -n "$OLD" ] && kill $OLD && echo "Stopped the old server." && sleep 1
echo "Starting the new Sideline Sheet..."
node server.js
