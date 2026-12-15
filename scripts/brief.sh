#!/bin/bash
# Weekday daily Market Brief refresh (launchd com.spridge.pension-planner.brief, Mon-Fri 06:35):
# prepares the latest cross-asset 1w/1m/3m move snapshot, asks headless Claude to research
# the verified news drivers and dynamic portfolio risks in data/market-brief.json, checks the
# file, commits it and triggers the normal daily rebuild/publish.
set -uo pipefail
cd "$(dirname "$0")/.."
export PATH="/opt/homebrew/bin:$HOME/.local/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"

# Weekday guard (1=Mon .. 5=Fri); pass --force to run on a weekend.
DOW=$(date +%u)
if [ "${1:-}" != "--force" ] && [ "$DOW" -gt 5 ]; then
  echo "weekend (day $DOW): skipping weekday brief refresh"
  exit 0
fi

LOG="logs/brief-$(date +%Y-%m).md"
mkdir -p logs
echo "=== brief $(date '+%F %T')" | tee -a "$LOG"
cp data/market-brief.json /tmp/market-brief.backup.json
TODAY=$(date +%Y-%m-%d)

notify() {
  local topic
  topic=$(cat "$HOME/projects/netwatch/ntfy-topic.txt" 2>/dev/null)
  [ -n "$topic" ] && curl -s -m 20 -H "Title: Pension Planner brief" -d "$1" "https://ntfy.sh/$topic" >/dev/null
  echo "$1"
}
restore() {
  cp /tmp/market-brief.backup.json data/market-brief.json
  git checkout -q -- . ':!data/market-brief.json' 2>/dev/null
  notify "Weekday brief refresh rejected: $1. Kept previous brief."
  exit 1
}

# Build live cross-asset move snapshot to ground the prompt in real numbers.
SNAPSHOT=$(node scripts/prep-brief-input.js) || restore "could not compute cross-asset movers"
PROMPT=$(node -e '
  const fs = require("fs");
  const tpl = fs.readFileSync("scripts/brief-prompt.md", "utf8");
  process.stdout.write(tpl.replaceAll("{{TODAY}}", process.argv[1]).replace("{{MOVERS_SNAPSHOT}}", process.argv[2]));
' "$TODAY" "$SNAPSHOT")

claude -p "$PROMPT" --allowedTools "Read" "Edit(data/market-brief.json)" "WebSearch" "WebFetch" \
  --permission-mode dontAsk >> "$LOG" 2>&1 || restore "claude exited with an error (see $LOG)"

# Only the market-brief file may change.
other=$(git status --porcelain | grep -v ' data/market-brief.json$' | grep -v '^?? logs/' || true)
[ -z "$other" ] || restore "it changed other files: $other"
node scripts/check-data.js brief || restore "the new brief failed data checks"
git diff --quiet data/market-brief.json && { echo "no changes"; exit 0; }

git add data/market-brief.json && git commit -q -m "Market brief refresh $TODAY" && echo "committed"
scripts/daily.sh
