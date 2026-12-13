#!/bin/sh
set -eu

ROOT=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
LAB=0
PORT=
while [ $# -gt 0 ]; do
  case "$1" in
    --lab) LAB=1 ;;
    --port) PORT=${2:?--port needs a number}; shift ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
  shift
done

[ -f "$ROOT/dist/index.html" ] || { echo "dist/ is missing: run npm run build first." >&2; exit 1; }
if [ -z "$PORT" ]; then
  PORT=$(python3 -c 'import socket; s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1]); s.close()')
fi
case "$PORT" in
  47831 | 47839) echo "Port $PORT is reserved (personal installation or Playwright)." >&2; exit 1 ;;
esac

BASE=$(mktemp -d "${TMPDIR:-/tmp}/aae-isolated-XXXXXX")
cleanup() {
  if [ -f "$BASE/server.pid" ] && kill -0 "$(cat "$BASE/server.pid")" 2>/dev/null; then kill "$(cat "$BASE/server.pid")"; fi
  rm -rf -- "$BASE"
}
trap cleanup EXIT
touch "$BASE/.aae-isolated"
mkdir -p "$BASE/home" "$BASE/state"

# Copy the protection lists before changing HOME or the isolated server will lose them.
ENTRIES=$(python3 -B -c 'import sys; sys.path.insert(0, sys.argv[1]); import protected; print("\n".join(str(entry) for source in protected.sources({}) for entry in source.entries))' "$ROOT/server")
if [ -n "$ENTRIES" ]; then
  printf '%s\n' "$ENTRIES" > "$BASE/state/protected-paths.txt"
fi

if [ "$LAB" = 1 ]; then
  python3 "$ROOT/tests/create_audit_lab.py" --destination "$BASE/home/lab" > "$BASE/lab.json"
fi

cd "$ROOT"
unset CLAUDE_CONFIG_DIR CODEX_HOME CLAUDE_CODE_PROJECT_DIR_NAME
HOME="$BASE/home" setsid nohup python3 server/main.py --port "$PORT" --state-dir "$BASE/state" \
  > "$BASE/server.log" 2>&1 < /dev/null &
echo $! > "$BASE/server.pid"

tries=0
until python3 -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:$PORT/', timeout=1)" 2>/dev/null; do
  tries=$((tries + 1))
  if [ "$tries" -gt 50 ] || ! kill -0 "$(cat "$BASE/server.pid")" 2>/dev/null; then
    echo "The server did not respond. Log at $BASE/server.log:" >&2
    cat "$BASE/server.log" >&2
    exit 1
  fi
  sleep 0.2
done
trap - EXIT

echo "URL:    http://127.0.0.1:$PORT/"
echo "PID:    $(cat "$BASE/server.pid")"
echo "Folder: $BASE (temporary HOME in home/, state in state/, log in server.log)"
[ "$LAB" = 1 ] && echo "Lab:    $BASE/home/lab (roots and oracle in $BASE/lab.json)"
echo "Stop:   $ROOT/.claude/skills/run-isolated/stop.sh $BASE"
