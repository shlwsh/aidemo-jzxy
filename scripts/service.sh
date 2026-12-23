#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ROLE="${ROLE:-main}"
PORT="${PORT:-8080}"
RUN_DIR="${ROOT_DIR}/run"
LOG_DIR="${ROOT_DIR}/logs"
PID_FILE="${RUN_DIR}/gateway-${ROLE}.pid"

mkdir -p "$RUN_DIR" "$LOG_DIR"

start_svc() {
  if [[ -f "$PID_FILE" ]] && kill -0 "$(cat "$PID_FILE")" 2>/dev/null; then
    echo "[service] Already running (pid=$(cat "$PID_FILE"))"
    return 0
  fi
  cd "$ROOT_DIR"
  nohup env PORT="$PORT" node packages/gateway-server/dist/index.js \
    >> "${LOG_DIR}/stdout.log" 2>> "${LOG_DIR}/stderr.log" &
  echo $! > "$PID_FILE"
  echo "[service] Started role=${ROLE} port=${PORT} pid=$!"
}

stop_svc() {
  if [[ -f "$PID_FILE" ]]; then
    local pid
    pid="$(cat "$PID_FILE")"
    if kill -0 "$pid" 2>/dev/null; then
      kill "$pid"
      sleep 1
    fi
    rm -f "$PID_FILE"
    echo "[service] Stopped pid=${pid}"
  else
    echo "[service] Not running"
  fi
}

status_svc() {
  if [[ -f "$PID_FILE" ]] && kill -0 "$(cat "$PID_FILE")" 2>/dev/null; then
    echo "[service] Running role=${ROLE} pid=$(cat "$PID_FILE") port=${PORT}"
    curl -s "http://127.0.0.1:${PORT}/health" || true
    echo ""
  else
    echo "[service] Stopped"
    exit 1
  fi
}

case "${1:-status}" in
  start) start_svc ;;
  stop) stop_svc ;;
  restart) stop_svc; start_svc ;;
  status) status_svc ;;
  logs) tail -n 80 "${LOG_DIR}/${2:-stdout}.log" ;;
  *) echo "Usage: $0 {start|stop|restart|status|logs [stdout|stderr]}"; exit 1 ;;
esac
