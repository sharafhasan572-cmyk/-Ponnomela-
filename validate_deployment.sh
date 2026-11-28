#!/usr/bin/env bash
set -uo pipefail

DATA_DIR_TARGET="${DATA_DIR:-/app/data}"
ALLOW_CUSTOM_DIR=0
CHECK_URL=""

for arg in "$@"; do
  case "$arg" in
    --dir=*)
      DATA_DIR_TARGET="${arg#--dir=}"
      ALLOW_CUSTOM_DIR=1
      ;;
    --url=*)
      CHECK_URL="${arg#--url=}"
      ;;
  esac
done

DATA_DIR_TARGET="${DATA_DIR_TARGET%/}"
DB_FILE="${DATA_DIR_TARGET}/ponnomela.db"
UPLOADS_DIR="${DATA_DIR_TARGET}/uploads"
FAILURES=0

pass() {
  echo "[PASS] $1"
}

fail() {
  echo "[FAIL] $1" >&2
  FAILURES=$((FAILURES + 1))
}

warn() {
  echo "[WARN] $1"
}

echo "=== Ponnomela Production Deployment Validation ==="
echo "Target DATA_DIR: ${DATA_DIR_TARGET} (uid=$(id -u), user=$(id -un 2>/dev/null || echo unknown))"

# 1. Confirm DATA_DIR maps to /app/data and persistent volume mount is present
if [ -n "${DATA_DIR:-}" ]; then
  if [ "$DATA_DIR" = "/app/data" ] || [ "$ALLOW_CUSTOM_DIR" -eq 1 ]; then
    pass "DATA_DIR is configured as '${DATA_DIR}'"
  else
    fail "DATA_DIR is '${DATA_DIR}', expected '/app/data' in production"
  fi
else
  fail "DATA_DIR environment variable is not set (expected '/app/data')"
fi

if [ -r /proc/mounts ]; then
  MOUNT_LINE=$(awk -v target="$DATA_DIR_TARGET" '$2 == target { print $1 " (" $3 ")" }' /proc/mounts | head -n 1)
  if [ -n "$MOUNT_LINE" ]; then
    pass "Persistent volume mount detected at '${DATA_DIR_TARGET}': ${MOUNT_LINE}"
  else
    if [ "${NODE_ENV:-}" = "production" ] && [ "$ALLOW_CUSTOM_DIR" -eq 0 ]; then
      fail "No dedicated volume mount found at '${DATA_DIR_TARGET}' in /proc/mounts (Cloud Run requires NFS mount at /app/data)"
    else
      warn "No separate volume mount entry at '${DATA_DIR_TARGET}' in /proc/mounts (expected in local non-container test)"
    fi
  fi
fi

# 2. Verify /app/data and /app/data/uploads exist and are writable
if [ ! -d "$DATA_DIR_TARGET" ]; then
  fail "Data directory '${DATA_DIR_TARGET}' does not exist."
else
  if [ -r "$DATA_DIR_TARGET" ] && [ -w "$DATA_DIR_TARGET" ]; then
    PROBE_FILE="${DATA_DIR_TARGET}/.ponnomela_write_probe_$$"
    if printf 'ok' >"$PROBE_FILE" 2>/dev/null && [ "$(cat "$PROBE_FILE" 2>/dev/null)" = "ok" ] && rm -f "$PROBE_FILE" 2>/dev/null; then
      pass "Directory '${DATA_DIR_TARGET}' exists and passed write/read/delete probe"
    else
      rm -f "$PROBE_FILE" 2>/dev/null || true
      fail "Directory '${DATA_DIR_TARGET}' failed write probe (check UID 1000 / NFS permissions)"
    fi
  else
    fail "Directory '${DATA_DIR_TARGET}' is not readable/writable by uid=$(id -u)"
  fi
fi

if [ -d "$DATA_DIR_TARGET" ]; then
  if [ ! -d "$UPLOADS_DIR" ]; then
    mkdir -p "$UPLOADS_DIR" 2>/dev/null || true
  fi
  if [ -d "$UPLOADS_DIR" ] && [ -r "$UPLOADS_DIR" ] && [ -w "$UPLOADS_DIR" ]; then
    UPLOADS_PROBE="${UPLOADS_DIR}/.ponnomela_uploads_probe_$$"
    if printf 'ok' >"$UPLOADS_PROBE" 2>/dev/null && [ "$(cat "$UPLOADS_PROBE" 2>/dev/null)" = "ok" ] && rm -f "$UPLOADS_PROBE" 2>/dev/null; then
      pass "Uploads directory '${UPLOADS_DIR}' is readable and writable"
    else
      rm -f "$UPLOADS_PROBE" 2>/dev/null || true
      fail "Uploads directory '${UPLOADS_DIR}' failed write probe"
    fi

    # Verify any existing uploaded image files are readable
    UNREADABLE_COUNT=$(find "$UPLOADS_DIR" -maxdepth 1 -type f ! -readable 2>/dev/null | wc -l | tr -d ' ')
    TOTAL_UPLOADS=$(find "$UPLOADS_DIR" -maxdepth 1 -type f 2>/dev/null | wc -l | tr -d ' ')
    if [ "${UNREADABLE_COUNT:-0}" -gt 0 ]; then
      fail "${UNREADABLE_COUNT} uploaded file(s) in '${UPLOADS_DIR}' are not readable by uid=$(id -u)"
    else
      pass "Uploaded media files in '${UPLOADS_DIR}' are accessible (files=${TOTAL_UPLOADS:-0})"
    fi
  else
    fail "Uploads directory '${UPLOADS_DIR}' is missing or not accessible"
  fi
fi

# 3. Verify SQLite database file exists and is accessible
if [ ! -f "$DB_FILE" ]; then
  fail "SQLite database file '${DB_FILE}' does not exist yet (start server or run 'npm run validate:deploy' to initialize)"
elif [ ! -r "$DB_FILE" ] || [ ! -w "$DB_FILE" ]; then
  fail "SQLite database file '${DB_FILE}' is not readable and writable"
else
  if command -v node >/dev/null 2>&1 && [ -d "./node_modules/better-sqlite3" ]; then
    if DB_CHECK_OUT=$(node -e "
      const Database = require('better-sqlite3');
      const db = new Database(process.argv[1], { readonly: true });
      const row = db.prepare(\"SELECT COUNT(*) AS count FROM sqlite_master WHERE type='table'\").get();
      const mode = db.pragma('journal_mode', { simple: true });
      db.close();
      if (!row || row.count < 14) {
        console.error('Expected >=14 tables, found ' + (row ? row.count : 0));
        process.exit(1);
      }
      console.log('tables=' + row.count + ', journal_mode=' + mode);
    " "$DB_FILE" 2>&1); then
      pass "SQLite database '${DB_FILE}' is accessible (${DB_CHECK_OUT})"
    else
      fail "SQLite database '${DB_FILE}' accessibility/schema check failed: ${DB_CHECK_OUT}"
    fi
  else
    pass "SQLite database file '${DB_FILE}' exists and has read/write permissions"
  fi
fi

# 4. Optional HTTP verification for /api/health and uploaded image serving
if [ -n "$CHECK_URL" ] && command -v curl >/dev/null 2>&1; then
  CHECK_URL="${CHECK_URL%/}"
  if curl -sf "${CHECK_URL}/api/health" >/dev/null 2>&1; then
    pass "HTTP health check passed at ${CHECK_URL}/api/health"
  else
    fail "HTTP health check failed at ${CHECK_URL}/api/health"
  fi

  SAMPLE_UPLOAD=$(find "$UPLOADS_DIR" -maxdepth 1 -type f \( -iname '*.png' -o -iname '*.jpg' -o -iname '*.jpeg' -o -iname '*.webp' \) 2>/dev/null | head -n 1)
  if [ -n "$SAMPLE_UPLOAD" ]; then
    SAMPLE_NAME=$(basename "$SAMPLE_UPLOAD")
    if curl -sf -o /dev/null "${CHECK_URL}/uploads/${SAMPLE_NAME}" 2>/dev/null; then
      pass "Uploaded image accessible over HTTP at ${CHECK_URL}/uploads/${SAMPLE_NAME}"
    else
      fail "Uploaded image failed HTTP check at ${CHECK_URL}/uploads/${SAMPLE_NAME}"
    fi
  fi
fi

# 5. Verify all required production environment variables (never printing secret values)
if [ "${NODE_ENV:-}" = "production" ]; then
  pass "NODE_ENV is set to 'production'"
else
  fail "NODE_ENV is '${NODE_ENV:-unset}', expected 'production'"
fi

if [ -n "${PORT:-}" ] && [ "${PORT}" -gt 0 ] 2>/dev/null; then
  pass "PORT is set to '${PORT}'"
else
  fail "PORT is not set to a valid numeric port (expected '8080' on Cloud Run)"
fi

if [ -n "${APP_URL:-}" ]; then
  if [ "$APP_URL" = "MY_APP_URL" ]; then
    fail "APP_URL is still set to placeholder 'MY_APP_URL'"
  elif printf '%s' "$APP_URL" | grep -Eq '^https?://[^[:space:]]+$'; then
    pass "APP_URL is set to '${APP_URL}'"
  else
    fail "APP_URL '${APP_URL}' is not a valid http(s) URL"
  fi
else
  warn "APP_URL is not set yet (bind to your live Cloud Run URL after first deploy)"
fi

if [ -z "${GEMINI_API_KEY:-}" ]; then
  fail "GEMINI_API_KEY is not set"
elif [ "${GEMINI_API_KEY}" = "MY_GEMINI_API_KEY" ]; then
  fail "GEMINI_API_KEY is still set to placeholder 'MY_GEMINI_API_KEY'"
else
  pass "GEMINI_API_KEY is set (length=${#GEMINI_API_KEY})"
fi

if [ -z "${ADMIN_PASSWORD:-}" ]; then
  fail "ADMIN_PASSWORD is not set"
elif [ "${#ADMIN_PASSWORD}" -lt 8 ]; then
  fail "ADMIN_PASSWORD must be at least 8 characters long (current length=${#ADMIN_PASSWORD})"
else
  pass "ADMIN_PASSWORD is set (length=${#ADMIN_PASSWORD})"
fi

echo "--------------------------------------------------"
if [ "$FAILURES" -gt 0 ]; then
  echo "Validation FAILED with ${FAILURES} issue(s)." >&2
  exit 1
fi

echo "Validation PASSED: persistent storage, SQLite database, uploads, and secrets are ready."
exit 0
