#!/usr/bin/env bash
set -euo pipefail

# Ponnomela (পণ্য মেলা) — Single-Command Idempotent Production Deployment Script
# Encapsulates GCP authentication, Artifact Registry/Filestore/Secret setup,
# container build & push, Cloud Run deployment with /app/data persistence,
# traffic routing (100% latest for SQLite), APP_URL binding, and health check.
#
# Usage:
#   export PROJECT_ID="your-gcp-project-id"
#   export ADMIN_PASSWORD="your-strong-admin-password"   # required on first run (min 8 chars)
#   export GEMINI_API_KEY="your-gemini-api-key"          # required on first run
#   ./final_deploy.sh
#
# Flags:
#   --local-docker    Build & push with local Docker + `gcloud auth configure-docker`
#   --reauth          Force interactive `gcloud auth login`
#   --skip-preflight  Skip local `tsc --noEmit` check before building
#   --dry-run         Print resolved plan without executing cloud mutations

LOCAL_DOCKER=0
FORCE_REAUTH=0
SKIP_PREFLIGHT=0
DRY_RUN=0

for arg in "$@"; do
  case "$arg" in
    --local-docker) LOCAL_DOCKER=1 ;;
    --reauth) FORCE_REAUTH=1 ;;
    --skip-preflight) SKIP_PREFLIGHT=1 ;;
    --dry-run) DRY_RUN=1 ;;
    *)
      echo "Unknown option: $arg" >&2
      exit 1
      ;;
  esac
done

REGION="${REGION:-asia-south1}"
ZONE="${ZONE:-${REGION}-a}"
SERVICE_NAME="${SERVICE_NAME:-ponnomela}"
REPO_NAME="${REPO_NAME:-ponnomela-repo}"
FILESTORE_NAME="${FILESTORE_NAME:-ponnomela-fs}"
FILESTORE_SHARE="${FILESTORE_SHARE:-ponnomela_data}"
VPC_NETWORK="${VPC_NETWORK:-default}"
IMAGE_TAG="${IMAGE_TAG:-$(date -u +%Y%m%d-%H%M%S)}"

ADMIN_SECRET_NAME="${ADMIN_SECRET_NAME:-ponnomela-admin-password}"
GEMINI_SECRET_NAME="${GEMINI_SECRET_NAME:-ponnomela-gemini-key}"

log() {
  echo "[Ponnomela Final Deploy] $*"
}

fail() {
  echo "[Ponnomela Final Deploy ERROR] $*" >&2
  exit 1
}

if [ ! -f "Dockerfile" ] || [ ! -f "package.json" ]; then
  fail "Run ./final_deploy.sh from the Ponnomela project root directory."
fi

if [ "$SKIP_PREFLIGHT" -eq 0 ] && [ -x "./node_modules/.bin/tsc" ]; then
  log "Running TypeScript preflight check (tsc --noEmit)..."
  ./node_modules/.bin/tsc --noEmit
fi

if [ "$DRY_RUN" -eq 0 ]; then
  command -v gcloud >/dev/null 2>&1 || fail "gcloud CLI is not installed."

  # 1. Idempotent Authentication
  ACTIVE_ACCOUNT="$(gcloud auth list --filter='status:ACTIVE' --format='value(account)' 2>/dev/null | head -n 1 || true)"
  if [ "$FORCE_REAUTH" -eq 1 ] || [ -z "$ACTIVE_ACCOUNT" ]; then
    log "Authenticating with Google Cloud..."
    gcloud auth login
    ACTIVE_ACCOUNT="$(gcloud auth list --filter='status:ACTIVE' --format='value(account)' 2>/dev/null | head -n 1 || true)"
  fi
  [ -n "$ACTIVE_ACCOUNT" ] || fail "No active gcloud account found after authentication."
  log "Authenticated as: $ACTIVE_ACCOUNT"
fi

PROJECT_ID="${PROJECT_ID:-$(gcloud config get-value project 2>/dev/null || true)}"
if [ -z "$PROJECT_ID" ] && [ "$DRY_RUN" -eq 0 ]; then
  fail "PROJECT_ID is not set. Export PROJECT_ID='your-gcp-project-id' and re-run."
fi
PROJECT_ID="${PROJECT_ID:-YOUR_GCP_PROJECT_ID}"
IMAGE_URI="${REGION}-docker.pkg.dev/${PROJECT_ID}/${REPO_NAME}/${SERVICE_NAME}:${IMAGE_TAG}"

log "Project:   $PROJECT_ID"
log "Region:    $REGION (Zone: $ZONE)"
log "Service:   $SERVICE_NAME"
log "Image URI: $IMAGE_URI"

if [ "$DRY_RUN" -eq 1 ]; then
  cat <<EOF

[DRY RUN] Idempotent execution plan:
  1. Auth check (\`gcloud auth list\` / \`gcloud auth login\` if unauthenticated) + \`gcloud config set project "$PROJECT_ID"\`
  2. Enable APIs: run, cloudbuild, artifactregistry, file, secretmanager
  3. Idempotently create Artifact Registry repo "$REPO_NAME" in "$REGION"
  4. Build & push "$IMAGE_URI" ($( [ "$LOCAL_DOCKER" -eq 1 ] && echo "gcloud auth configure-docker + docker build/push" || echo "gcloud builds submit" ))
  5. Idempotently create/update Secret Manager secrets "$ADMIN_SECRET_NAME" & "$GEMINI_SECRET_NAME" + IAM accessor binding
  6. Idempotently create/locate Cloud Filestore NFS instance "$FILESTORE_NAME" (share: "$FILESTORE_SHARE")
  7. Deploy "$SERVICE_NAME" with gen2, VPC egress, --max-instances=1, DATA_DIR=/app/data, and NFS mount at /app/data
  8. Route 100% traffic to latest revision, bind APP_URL=\${PUBLIC_URL}, and verify \${PUBLIC_URL}/api/health
EOF
  exit 0
fi

gcloud config set project "$PROJECT_ID" >/dev/null

# 2. Enable Required GCP APIs (idempotent)
log "Ensuring required Google Cloud APIs are enabled..."
gcloud services enable \
  run.googleapis.com \
  cloudbuild.googleapis.com \
  artifactregistry.googleapis.com \
  file.googleapis.com \
  secretmanager.googleapis.com >/dev/null

# 3. Ensure Artifact Registry Repository Exists (idempotent)
if ! gcloud artifacts repositories describe "$REPO_NAME" --location="$REGION" >/dev/null 2>&1; then
  log "Creating Artifact Registry repository '$REPO_NAME'..."
  gcloud artifacts repositories create "$REPO_NAME" \
    --repository-format=docker \
    --location="$REGION" \
    --description="Ponnomela Docker images"
fi

# 4. Build & Push Container Image
if [ "$LOCAL_DOCKER" -eq 1 ]; then
  command -v docker >/dev/null 2>&1 || fail "--local-docker passed, but docker CLI is missing."
  log "Configuring Docker credentials for ${REGION}-docker.pkg.dev..."
  gcloud auth configure-docker "${REGION}-docker.pkg.dev" --quiet
  log "Building Docker image '$IMAGE_URI'..."
  docker build -t "$IMAGE_URI" .
  log "Pushing Docker image '$IMAGE_URI'..."
  docker push "$IMAGE_URI"
else
  log "Building and pushing '$IMAGE_URI' via Cloud Build..."
  gcloud builds submit --tag "$IMAGE_URI" .
fi

# 5. Idempotent Secret Manager Provisioning (never hardcodes secrets)
ensure_secret() {
  local secret_name="$1"
  local secret_val="${2:-}"

  if gcloud secrets describe "$secret_name" >/dev/null 2>&1; then
    if [ -n "$secret_val" ]; then
      log "Updating Secret Manager secret '$secret_name'..."
      printf '%s' "$secret_val" | gcloud secrets versions add "$secret_name" --data-file=- >/dev/null
    else
      log "Reusing existing Secret Manager secret '$secret_name'."
    fi
  else
    [ -n "$secret_val" ] || fail "Secret '$secret_name' does not exist yet. Provide its environment variable and re-run."
    log "Creating Secret Manager secret '$secret_name'..."
    printf '%s' "$secret_val" | gcloud secrets create "$secret_name" --data-file=- >/dev/null
  fi
}

if [ -n "${ADMIN_PASSWORD:-}" ] && [ "${#ADMIN_PASSWORD}" -lt 8 ]; then
  fail "ADMIN_PASSWORD must be at least 8 characters long."
fi
if [ "${GEMINI_API_KEY:-}" = "MY_GEMINI_API_KEY" ]; then
  fail "GEMINI_API_KEY cannot be placeholder 'MY_GEMINI_API_KEY'."
fi

ensure_secret "$ADMIN_SECRET_NAME" "${ADMIN_PASSWORD:-}"
ensure_secret "$GEMINI_SECRET_NAME" "${GEMINI_API_KEY:-}"

PROJECT_NUMBER="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')"
RUNTIME_SA="${PROJECT_NUMBER}-compute@developer.gserviceaccount.com"

for secret_name in "$ADMIN_SECRET_NAME" "$GEMINI_SECRET_NAME"; do
  gcloud secrets add-iam-policy-binding "$secret_name" \
    --member="serviceAccount:${RUNTIME_SA}" \
    --role="roles/secretmanager.secretAccessor" >/dev/null
done

# 6. Idempotent Cloud Filestore NFS Lookup / Creation
NEW_FILESTORE=0
if [ -z "${NFS_IP:-}" ]; then
  if ! gcloud filestore instances describe "$FILESTORE_NAME" --zone="$ZONE" >/dev/null 2>&1; then
    log "Creating Cloud Filestore NFS instance '$FILESTORE_NAME' in '$ZONE'..."
    gcloud filestore instances create "$FILESTORE_NAME" \
      --zone="$ZONE" \
      --tier=BASIC_HDD \
      --file-share="name=${FILESTORE_SHARE},capacity=1TB" \
      --network="name=${VPC_NETWORK}"
    NEW_FILESTORE=1
  fi
  NFS_IP="$(gcloud filestore instances describe "$FILESTORE_NAME" --zone="$ZONE" --format='value(networks[0].ipAddresses[0])')"
fi
[ -n "$NFS_IP" ] || fail "Failed to resolve Filestore NFS IP."

if [ "$NEW_FILESTORE" -eq 1 ]; then
  log "NOTICE: Newly created Filestore share must be writable by UID 1000 (container user 'node'):"
  log "  Mount ${NFS_IP}:/${FILESTORE_SHARE} on a VPC VM and run: sudo mkdir -p /mnt/nfs/uploads && sudo chown -R 1000:1000 /mnt/nfs"
fi

# 7. Idempotent Cloud Run Deploy with /app/data Persistent Volume
log "Deploying '$SERVICE_NAME' to Google Cloud Run..."
gcloud run deploy "$SERVICE_NAME" \
  --image="$IMAGE_URI" \
  --region="$REGION" \
  --platform=managed \
  --execution-environment=gen2 \
  --allow-unauthenticated \
  --port=8080 \
  --cpu=1 \
  --memory=1Gi \
  --max-instances=1 \
  --network="$VPC_NETWORK" \
  --vpc-egress=private-ranges-only \
  --add-volume="name=ponnomela-data,type=nfs,location=${NFS_IP}:/${FILESTORE_SHARE}" \
  --add-volume-mount="volume=ponnomela-data,mount-path=/app/data" \
  --set-env-vars="NODE_ENV=production,DATA_DIR=/app/data" \
  --set-secrets="ADMIN_PASSWORD=${ADMIN_SECRET_NAME}:latest,GEMINI_API_KEY=${GEMINI_SECRET_NAME}:latest"

# 8. Enforce 100% Traffic on Latest Revision, Bind APP_URL, and Verify /api/health
gcloud run services update-traffic "$SERVICE_NAME" \
  --region="$REGION" \
  --to-latest >/dev/null

PUBLIC_URL="$(gcloud run services describe "$SERVICE_NAME" --region="$REGION" --format='value(status.url)')"
[ -n "$PUBLIC_URL" ] || fail "Could not retrieve Cloud Run service URL."

log "Binding APP_URL=${PUBLIC_URL}..."
gcloud run services update "$SERVICE_NAME" \
  --region="$REGION" \
  --update-env-vars="APP_URL=${PUBLIC_URL}" >/dev/null

log "Verifying ${PUBLIC_URL}/api/health..."
curl -sf "${PUBLIC_URL}/api/health" && echo ""
log "Ponnomela deployed successfully: ${PUBLIC_URL}"
