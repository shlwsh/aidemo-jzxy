#!/usr/bin/env bash
set -euo pipefail

# AI Gateway (TypeScript) 主机编译包部署脚本
# 支持: --role main|standby --env prod|test --skip-build --port 8080

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ROLE="main"
ENV_NAME="prod"
SKIP_BUILD="false"
PORT="8080"
BACKUP_DIR="${ROOT_DIR}/backup"
RUN_DIR="${ROOT_DIR}/run"
LOG_DIR="${ROOT_DIR}/logs"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --role) ROLE="$2"; shift 2 ;;
    --env) ENV_NAME="$2"; shift 2 ;;
    --port) PORT="$2"; shift 2 ;;
    --skip-build) SKIP_BUILD="true"; shift ;;
    *) echo "Unknown arg: $1"; exit 1 ;;
  esac
done

if [[ "$ROLE" == "standby" && "$PORT" == "8080" ]]; then
  PORT="8081"
fi

echo "[deploy] 1. 检查运行依赖 (node / pnpm / psql)"
command -v node >/dev/null 2>&1 || { echo "Missing node"; exit 1; }
command -v pnpm >/dev/null 2>&1 || { echo "Missing pnpm"; exit 1; }

mkdir -p "$BACKUP_DIR" "$RUN_DIR" "$LOG_DIR"

echo "[deploy] 2. 备份旧编译产物（最多保留最近 5 份）"
if [[ -d "${ROOT_DIR}/packages/gateway-server/dist" ]]; then
  TS="$(date +%Y%m%d_%H%M%S)"
  tar -czf "${BACKUP_DIR}/gateway-dist-${TS}.tar.gz" -C "${ROOT_DIR}" \
    packages/shared/dist packages/gateway-server/dist dashboard/dist 2>/dev/null || true
  ls -1t "${BACKUP_DIR}"/gateway-dist-*.tar.gz 2>/dev/null | tail -n +6 | xargs -r rm -f
fi

if [[ "$SKIP_BUILD" != "true" ]]; then
  echo "[deploy] 3. 安装依赖并全栈 TypeScript 编译 (env=${ENV_NAME})"
  cd "$ROOT_DIR"
  pnpm install --no-frozen-lockfile
  pnpm build
  echo "[deploy] 4. 执行 PostgreSQL 幂等迁移"
  pnpm db:migrate
fi

echo "[deploy] 5. 重启服务 (role=${ROLE}, port=${PORT})"
PORT="$PORT" ROLE="$ROLE" "${ROOT_DIR}/scripts/service.sh" restart

echo "[deploy] 6. 健康检查探活"
for i in {1..15}; do
  if curl -sf "http://127.0.0.1:${PORT}/health" >/dev/null; then
    echo "[deploy] 服务就绪: http://127.0.0.1:${PORT}/health"
    exit 0
  fi
  sleep 1
done

echo "[deploy] 健康检查超时，请查看 ${LOG_DIR}/stderr.log"
exit 1
