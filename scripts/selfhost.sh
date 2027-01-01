#!/bin/sh
# Serves this site from this Mac behind a free Cloudflare quick tunnel. Usage: scripts/selfhost.sh [start|restart|stop|status]
# "restart" rebuilds and swaps only the app, so the public address stays the same.
# Settings come from .env (data and AI keys) and .env.tunnel (passcode and email), both git-ignored.
set -eu
cd "$(dirname "$0")/.."
RUN=.data
PORT=3200
mkdir -p "$RUN"

alive() { [ -f "$RUN/$1.pid" ] && kill -0 "$(cat "$RUN/$1.pid")" 2>/dev/null; }
url() { grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' "$RUN/tunnel.log" 2>/dev/null | head -1; }
# Its own session, so closing the terminal or app that started it leaves it running.
detach() { name=$1; shift; nohup perl -MPOSIX -e 'setsid; exec @ARGV' "$@" >"$RUN/$name.log" 2>&1 </dev/null & echo $! >"$RUN/$name.pid"; }
halt() { for n in "$@"; do if alive "$n"; then kill "$(cat "$RUN/$n.pid")"; fi; rm -f "$RUN/$n.pid"; done; }
stop() { halt tunnel app awake; }

settings() {
  [ -f .env.tunnel ] || { echo "Missing .env.tunnel (SITE_PASSCODE, SITE_RESET_EMAIL, SMTP_*)." >&2; exit 1; }
  set -a; . ./.env.tunnel; set +a
  case "${SITE_PASSCODE:-}" in [0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]) ;; *) echo "SITE_PASSCODE must be 8 digits: refusing to publish the site." >&2; exit 1 ;; esac
}

app() {
  i=0; while curl -s -o /dev/null "http://127.0.0.1:$PORT/gate"; do i=$((i+1)); [ $i -lt 30 ] || { echo "Port $PORT is still in use." >&2; stop; exit 1; }; sleep 1; done
  detach app node_modules/.bin/next start -H 127.0.0.1 -p $PORT
  i=0; until curl -s -o /dev/null "http://127.0.0.1:$PORT/gate"; do i=$((i+1)); [ $i -lt 60 ] || { echo "The app did not start; see $RUN/app.log" >&2; exit 1; }; sleep 1; done
  # Nothing stays public unless the passcode gate is really answering.
  code=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/api/players")
  [ "$code" = 401 ] || { echo "The passcode gate is not on (got $code). Stopping." >&2; stop; exit 1; }
  detach awake caffeinate -is -w "$(cat "$RUN/app.pid")"
}

case "${1:-start}" in
  stop) stop; echo "Stopped." ;;
  status)
    for n in app tunnel awake; do if alive $n; then echo "$n: running"; else echo "$n: stopped"; fi; done
    if alive tunnel; then url; fi ;;
  start)
    settings
    stop
    pnpm build
    app
    detach tunnel cloudflared tunnel --no-autoupdate --url "http://127.0.0.1:$PORT"
    i=0; until [ -n "$(url)" ]; do i=$((i+1)); [ $i -lt 60 ] || { echo "No address yet; see $RUN/tunnel.log" >&2; exit 1; }; sleep 1; done
    echo "Open: $(url)" ;;
  restart)
    settings
    alive tunnel || { echo "The tunnel is not running: use start." >&2; exit 1; }
    # Build while the old copy is down: rebuilding under a running server breaks it anyway.
    halt app awake
    pnpm build
    app
    echo "Open: $(url)" ;;
  *) echo "Usage: $0 [start|restart|stop|status]" >&2; exit 2 ;;
esac
