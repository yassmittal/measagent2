#!/usr/bin/env bash
#
# Bring the whole stack up in one command, in the order that works.
#
#   mongo ──► api ──► (wait for /health) ──► web
#
# Usage:
#   bun run stack

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUN_DIR="$ROOT/.dev"

# Exported below so the api server and this script's health check can never
# disagree about where the api is supposed to be.
API_PORT="${API_PORT:-3010}"
WEB_PORT="${WEB_PORT:-3000}"

mkdir -p "$RUN_DIR"
CHILD_PIDS=()

is_listening() { lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1; }

log()  { printf '\033[1;34m▸\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m!\033[0m %s\n' "$*"; }

shutdown() {
  # Nothing was ours to start, so there is nothing to tear down.
  (( ${#CHILD_PIDS[@]} == 0 )) && return

  echo
  log 'Shutting down…'
  for pid in "${CHILD_PIDS[@]:-}"; do
    [[ -n "$pid" ]] && kill "$pid" 2>/dev/null || true
  done
  # Mongo is left running on purpose: it is cheap, holds the conversation
  # history, and `bun run db:stop` is the deliberate way to put it away.
  wait 2>/dev/null || true
  log 'Stopped. MongoDB is still up — `bun run db:stop` to stop it too.'
}
trap shutdown EXIT INT TERM

# Starts a background service and remembers its pid, unless its port is already
# taken — re-running this script must not produce two of anything. Returns
# non-zero when it left an existing service alone.
start_service() {
  local name="$1" port="$2" logfile="$3"
  shift 3

  if is_listening "$port"; then
    warn "$name already listening on :$port — leaving it alone"
    return 1
  fi

  log "Starting $name on :$port  (logs: ${logfile#"$ROOT"/})"
  "$@" >"$logfile" 2>&1 &
  CHILD_PIDS+=("$!")
}

wait_for_http() {
  local name="$1" url="$2" attempts="${3:-60}"
  for _ in $(seq 1 "$attempts"); do
    if curl -fs -o /dev/null --max-time 2 "$url"; then
      log "$name is up"
      return 0
    fi
    sleep 1
  done
  warn "$name did not come up — check its log above"
  return 1
}

# ── 1. Database ──────────────────────────────────────────────────────────────
log 'Starting MongoDB…'
"$ROOT/scripts/mongodb.sh" start

# ── 2. API ───────────────────────────────────────────────────────────────────
MA_PORT="$API_PORT" start_service 'api' "$API_PORT" "$RUN_DIR/api.log" \
  bun --filter '@measagent/api' dev || true
wait_for_http 'api' "http://127.0.0.1:$API_PORT/health"

# ── 3. Web ───────────────────────────────────────────────────────────────────
PORT="$WEB_PORT" start_service 'web' "$WEB_PORT" "$RUN_DIR/web.log" \
  bun --filter '@measagent/web' dev || true

echo
log "Web    http://localhost:$WEB_PORT"
log "API    http://127.0.0.1:$API_PORT   (docs: /documentation)"
log "Mongo  mongodb://127.0.0.1:27018/measagent"
echo
if (( ${#CHILD_PIDS[@]} == 0 )); then
  log 'Everything was already running — nothing left for this script to do.'
  exit 0
fi

log 'Ctrl-C to stop. Live logs:  tail -f .dev/*.log'

wait
