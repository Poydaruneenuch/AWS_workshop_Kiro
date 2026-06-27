#!/usr/bin/env bash
#
# dev.sh — bring up local development infrastructure (PostgreSQL + Redis).
# Non-interactive: safe to run from CI or automation. Idempotent.
#
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

cd "${ROOT_DIR}"

# Prefer `docker compose` (v2); fall back to legacy `docker-compose`.
if docker compose version >/dev/null 2>&1; then
  COMPOSE="docker compose"
elif command -v docker-compose >/dev/null 2>&1; then
  COMPOSE="docker-compose"
else
  echo "error: docker compose is not available on PATH" >&2
  exit 1
fi

echo "==> Starting dev infrastructure (postgres:15 + redis:7) ..."
${COMPOSE} up -d postgres redis

echo "==> Waiting for services to become healthy ..."
${COMPOSE} ps

echo "==> Dev infrastructure is up."
echo "    Postgres : postgresql://election:election_dev_password@localhost:5432/election"
echo "    Redis    : redis://localhost:6379"
echo "    Stop with: ${COMPOSE} down"
