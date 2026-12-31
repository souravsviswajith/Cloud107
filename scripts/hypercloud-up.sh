#!/usr/bin/env bash
set -Eeuo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

fail() {
  printf '[cloud107] ERROR: %s\n' "$1" >&2
  exit 1
}
new_secret() { openssl rand -hex 32; }
read_env() { awk -F= -v key="$1" '$1 == key { sub(/^[^=]*=/, ""); print; exit }' .env 2>/dev/null || true; }
set_env() {
  local key="$1" value="$2" tmp
  tmp="$(mktemp .env.tmp.XXXXXX)"
  awk -F= -v key="$key" -v value="$value" '
    BEGIN { found=0 }
    $1 == key { print key "=" value; found=1; next }
    { print }
    END { if (!found) print key "=" value }
  ' .env > "$tmp"
  chmod 600 "$tmp"
  mv "$tmp" .env
}

command -v docker >/dev/null 2>&1 || fail "Docker is not installed. Install Docker Engine/Desktop and run setup again."
docker info >/dev/null 2>&1 || fail "Docker Engine is not running. Start Docker and run setup again."
command -v openssl >/dev/null 2>&1 || fail "OpenSSL is required to generate local secrets."

if [[ -L .env ]]; then fail ".env must be a regular file, not a symlink."; fi
if [[ ! -f .env ]]; then
  umask 077
  printf 'SQL_ADMIN_PASSWORD=%s\n' "$(new_secret)" > .env
fi

SQL_ADMIN_PASSWORD="$(read_env SQL_ADMIN_PASSWORD)"
[[ "$SQL_ADMIN_PASSWORD" =~ ^[A-Za-z0-9_-]{32,}$ && ! "$SQL_ADMIN_PASSWORD" =~ ^(change-this|replace-with|your_) ]] ||
  fail "SQL_ADMIN_PASSWORD must be a non-placeholder secret with at least 32 URL-safe characters. Existing database installations must keep their current admin password."

FIREBASE_API_KEY="$(read_env FIREBASE_API_KEY)"
FIREBASE_PROJECT_ID="$(read_env FIREBASE_PROJECT_ID)"
FIREBASE_AUTH_DOMAIN="$(read_env FIREBASE_AUTH_DOMAIN)"

if [[ -z "$FIREBASE_API_KEY" || -z "$FIREBASE_PROJECT_ID" ]] && [[ -f firebase-applet-config.json ]] && command -v python3 >/dev/null 2>&1; then
  FIREBASE_API_KEY="${FIREBASE_API_KEY:-$(python3 -c 'import json; print(json.load(open("firebase-applet-config.json")).get("apiKey",""))')}"
  FIREBASE_PROJECT_ID="${FIREBASE_PROJECT_ID:-$(python3 -c 'import json; print(json.load(open("firebase-applet-config.json")).get("projectId",""))')}"
  FIREBASE_AUTH_DOMAIN="${FIREBASE_AUTH_DOMAIN:-$(python3 -c 'import json; print(json.load(open("firebase-applet-config.json")).get("authDomain",""))')}"
fi
if [[ -z "$FIREBASE_API_KEY" ]]; then read -r -p "Firebase Web API key: " FIREBASE_API_KEY; fi
if [[ -z "$FIREBASE_PROJECT_ID" ]]; then read -r -p "Firebase Project ID: " FIREBASE_PROJECT_ID; fi
if [[ -z "$FIREBASE_AUTH_DOMAIN" ]]; then
  read -r -p "Firebase Auth domain [${FIREBASE_PROJECT_ID}.firebaseapp.com]: " FIREBASE_AUTH_DOMAIN
  FIREBASE_AUTH_DOMAIN="${FIREBASE_AUTH_DOMAIN:-${FIREBASE_PROJECT_ID}.firebaseapp.com}"
fi

[[ "$FIREBASE_API_KEY" =~ ^[A-Za-z0-9_-]{20,}$ ]] || fail "Firebase API key format is invalid."
[[ "$FIREBASE_PROJECT_ID" =~ ^[a-z][a-z0-9-]{4,62}$ ]] || fail "Firebase Project ID format is invalid."
[[ "$FIREBASE_AUTH_DOMAIN" =~ ^[A-Za-z0-9.-]+$ ]] || fail "Firebase Auth domain format is invalid."

SQL_DB_NAME="$(read_env SQL_DB_NAME)"
SQL_DB_NAME="${SQL_DB_NAME:-cloud107}"
[[ "$SQL_DB_NAME" =~ ^[A-Za-z0-9_]{1,63}$ ]] || fail "SQL_DB_NAME must contain only letters, numbers, and underscores."

SQL_MIGRATION_PASSWORD="$(read_env SQL_MIGRATION_PASSWORD)"
SQL_PASSWORD="$(read_env SQL_PASSWORD)"
PLANNER_SECRET="$(read_env C107_PLANNER_SHARED_SECRET)"
if [[ ! "$SQL_MIGRATION_PASSWORD" =~ ^[A-Za-z0-9_-]{32,}$ || "$SQL_MIGRATION_PASSWORD" =~ ^(change-this|replace-with|your_) || "$SQL_MIGRATION_PASSWORD" == "$SQL_ADMIN_PASSWORD" ]]; then
  SQL_MIGRATION_PASSWORD="$(new_secret)"
fi
if [[ ! "$SQL_PASSWORD" =~ ^[A-Za-z0-9_-]{32,}$ || "$SQL_PASSWORD" =~ ^(change-this|replace-with|your_) || "$SQL_PASSWORD" == "$SQL_ADMIN_PASSWORD" || "$SQL_PASSWORD" == "$SQL_MIGRATION_PASSWORD" ]]; then
  SQL_PASSWORD="$(new_secret)"
fi
if [[ ! "$PLANNER_SECRET" =~ ^[A-Za-z0-9_-]{32,}$ || "$PLANNER_SECRET" =~ ^(change-this|replace-with|your_) || "$PLANNER_SECRET" == "$SQL_ADMIN_PASSWORD" || "$PLANNER_SECRET" == "$SQL_PASSWORD" || "$PLANNER_SECRET" == "$SQL_MIGRATION_PASSWORD" ]]; then
  PLANNER_SECRET="$(new_secret)"
fi

set_env SQL_ADMIN_USER postgres
set_env SQL_ADMIN_PASSWORD "$SQL_ADMIN_PASSWORD"
set_env SQL_MIGRATION_PASSWORD "$SQL_MIGRATION_PASSWORD"
set_env SQL_DB_NAME "$SQL_DB_NAME"
set_env SQL_USER cloud107_app
set_env SQL_HOST postgres
set_env SQL_PASSWORD "$SQL_PASSWORD"
set_env FIREBASE_API_KEY "$FIREBASE_API_KEY"
set_env FIREBASE_PROJECT_ID "$FIREBASE_PROJECT_ID"
set_env FIREBASE_AUTH_DOMAIN "$FIREBASE_AUTH_DOMAIN"
set_env C107_PLANNER_SHARED_SECRET "$PLANNER_SECRET"
set_env C107_PLANNER_ENDPOINT http://core107-planner:5107

APP_URL="$(read_env APP_URL)"
APP_URL="${APP_URL:-http://localhost:3000}"
C107_ALLOWED_ORIGINS="$(read_env C107_ALLOWED_ORIGINS)"
C107_ALLOWED_ORIGINS="${C107_ALLOWED_ORIGINS:-$APP_URL}"
set_env APP_URL "$APP_URL"
set_env C107_ALLOWED_ORIGINS "$C107_ALLOWED_ORIGINS"
chmod 600 .env

docker compose config --quiet || fail "Docker Compose configuration is invalid. Review .env and docker-compose.yml."
docker compose up --build -d || fail "Cloud107 could not start. Inspect logs with: docker compose logs --tail=200"

ready=false
for _ in $(seq 1 30); do
  if curl --fail --silent --max-time 3 http://127.0.0.1:3000/api/v1/health >/dev/null 2>&1; then
    ready=true
    break
  fi
  sleep 2
done
[[ "$ready" == true ]] || fail "Cloud107 did not become healthy. Inspect: docker compose logs --tail=200 cloud107 core107-planner postgres cloud107-db-bootstrap cloud107-migrate"

printf '[cloud107] Cloud107 is running at http://localhost:3000\n'
if command -v open >/dev/null 2>&1; then
  open http://localhost:3000
elif command -v xdg-open >/dev/null 2>&1; then
  xdg-open http://localhost:3000 >/dev/null 2>&1 &
else
  printf 'Open http://localhost:3000 in your browser.\n'
fi
