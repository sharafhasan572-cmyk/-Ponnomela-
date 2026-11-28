#!/usr/bin/env bash
set -euo pipefail

# Ponnomela (পণ্য মেলা) — Automated Google Cloud Run Deployment Script
# Usage:
#   export PROJECT_ID="your-gcp-project-id"
#   export ADMIN_PASSWORD="your-strong-admin-password"   # min 8 chars (only needed on first run or rotation)
#   export GEMINI_API_KEY="your-gemini-api-key"          # only needed on first run or rotation
#   ./deploy.sh
#
# Optional flags:
#   --local-docker   Build and push using local `docker` instead of Cloud Build
#   --dry-run        Print resolved configuration and gcloud commands without executing

LOCAL_DOCKER=0
DRY_RUN=0

for arg in "$@"; do
  case "$arg" in
    --local-docker) LOCAL_DOCKER=1 ;;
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
  echo "[Ponnomela Deploy] $*"
}

fail() {
  echo "[Ponnomela Deploy ERROR] $*" >&2
  exit 1
}

if [ ! -f "Dockerfile" ]; then
  fail "Dockerfile not found. Run ./deploy.sh from the Ponnomela project root."
fi

if [ "$DRY_RUN" -eq 0 ]; then
  command -v gcloud >/dev/null 2>&1 || fail "gcloud CLI is not installed. Install Google Cloud SDK first."
fi

PROJECT_ID="${PROJECT_ID:-$(gcloud config get-value project 2>/dev/null || true)}"
if [ -z "$PROJECT_ID" ] && [ "$DRY_RUN" -eq 0 ]; then
  fail "PROJECT_ID is not set. Run: export PROJECT_ID='your-gcp-project-id'"
fi
PROJECT_ID="${PROJECT_ID:-YOUR_GCP_PROJECT_ID}"

IMAGE_URI="${REGION}-docker.pkg.dev/${PROJECT_ID}/${REPO_NAME}/${SERVICE_NAME}:${IMAGE_TAG}"

log "Project:   $PROJECT_ID"
log "Region:    $REGION (Zone: $ZONE)"
log "Service:   $SERVICE_NAME"
log "Image URI: $IMAGE_URI"
log "Volume:    /app/data (DATA_DIR=/app/data)"

if [ "$DRY_RUN" -eq 1 ]; then
  cat <<EOF

[DRY RUN] Would execute the following deployment sequence:
  1. gcloud config set project "$PROJECT_ID"
  2. gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com file.googleapis.com secretmanager.googleapis.com
  3. Ensure Artifact Registry repo "$REPO_NAME" in "$REGION"
  4. Build & push "$IMAGE_URI" from Dockerfile ($( [ "$LOCAL_DOCKER" -eq 1 ] && echo "local docker" || echo "gcloud builds submit" ))
  5. Ensure Secret Manager secrets "$ADMIN_SECRET_NAME" and "$GEMINI_SECRET_NAME" + IAM roles/secretmanager.secretAccessor
  6. Ensure Cloud Filestore NFS instance "$FILESTORE_NAME" (share: "$FILESTORE_SHARE", network: "$VPC_NETWORK")
  7. gcloud run deploy "$SERVICE_NAME" \\
       --image="$IMAGE_URI" \\
       --region="$REGION" \\
       --platform=managed \\
       --execution-environment=gen2 \\
       --allow-unauthenticated \\
       --port=8080 \\
       --cpu=1 --memory=1Gi --max-instances=1 \\
       --network="$VPC_NETWORK" --vpc-egress=private-ranges-only \\
       --add-volume="name=ponnomela-data,type=nfs,location=\${NFS_IP}:/${FILESTORE_SHARE}" \\
       --add-volume-mount="volume=ponnomela-data,mount-path=/app/data" \\
       --set-env-vars="NODE_ENV=production,DATA_DIR=/app/data" \\
       --set-secrets="ADMIN_PASSWORD=${ADMIN_SECRET_NAME}:latest,GEMINI_API_KEY=${GEMINI_SECRET_NAME}:latest"
  8. Retrieve PUBLIC_URL and run: gcloud run services update "$SERVICE_NAME" --region="$REGION" --update-env-vars="APP_URL=\${PUBLIC_URL}"
  9. Verify \${PUBLIC_URL}/api/health
EOF
  exit 0
fi

gcloud config set project "$PROJECT_ID" >/dev/null

log "Enabling required Google Cloud APIs..."
gcloud services enable \
  run.googleapis.com \
  cloudbuild.googleapis.com \
  artifactregistry.googleapis.com \
  file.googleapis.com \
  secretmanager.googleapis.com

# 1. Artifact Registry repository
if ! gcloud artifacts repositories describe "$REPO_NAME" --location="$REGION" >/dev/null 2>&1; then
  log "Creating Artifact Registry Docker repository '$REPO_NAME' in '$REGION'..."
  gcloud artifacts repositories create "$REPO_NAME" \
    --repository-format=docker \
    --location="$REGION" \
    --description="Ponnomela Docker images"
fi

# 2. Build & Push Docker image
if [ "$LOCAL_DOCKER" -eq 1 ]; then
  command -v docker >/dev/null 2>&1 || fail "--local-docker requested, but docker CLI is not installed."
  log "Configuring Docker auth for ${REGION}-docker.pkg.dev..."
  gcloud auth configure-docker "${REGION}-docker.pkg.dev" --quiet
  log "Building and pushing container image with local Docker..."
  docker build -t "$IMAGE_URI" .
  docker push "$IMAGE_URI"
else
  log "Building and pushing container image via Cloud Build..."
  gcloud builds submit --tag "$IMAGE_URI" .
fi

# 3. Configure Secret Manager (ADMIN_PASSWORD & GEMINI_API_KEY) without hardcoding values
upsert_secret() {
  local secret_name="$1"
  local secret_value="$2"

  if gcloud secrets describe "$secret_name" >/dev/null 2>&1; then
    log "Adding new secret version to '$secret_name'..."
    printf '%s' "$secret_value" | gcloud secrets versions add "$secret_name" --data-file=- >/dev/null
  else
    log "Creating Secret Manager secret '$secret_name'..."
    printf '%s' "$secret_value" | gcloud secrets create "$secret_name" --data-file=- >/dev/null
  fi
}

if [ -n "${ADMIN_PASSWORD:-}" ]; then
  if [ "${#ADMIN_PASSWORD}" -lt 8 ]; then
    fail "ADMIN_PASSWORD must be at least 8 characters."
  fi
  upsert_secret "$ADMIN_SECRET_NAME" "$ADMIN_PASSWORD"
elif ! gcloud secrets describe "$ADMIN_SECRET_NAME" >/dev/null 2>&1; then
  fail "Secret '$ADMIN_SECRET_NAME' does not exist yet. Export ADMIN_PASSWORD (min 8 chars) and re-run."
fi

if [ -n "${GEMINI_API_KEY:-}" ]; then
  if [ "$GEMINI_API_KEY" = "MY_GEMINI_API_KEY" ]; then
    fail "GEMINI_API_KEY cannot be placeholder 'MY_GEMINI_API_KEY'."
  fi
  upsert_secret "$GEMINI_SECRET_NAME" "$GEMINI_API_KEY"
elif ! gcloud secrets describe "$GEMINI_SECRET_NAME" >/dev/null 2>&1; then
  fail "Secret '$GEMINI_SECRET_NAME' does not exist yet. Export GEMINI_API_KEY and re-run."
fi

PROJECT_NUMBER="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')"
RUNTIME_SA="${PROJECT_NUMBER}-compute@developer.gserviceaccount.com"

for secret_name in "$ADMIN_SECRET_NAME" "$GEMINI_SECRET_NAME"; do
  gcloud secrets add-iam-policy-binding "$secret_name" \
    --member="serviceAccount:${RUNTIME_SA}" \
    --role="roles/secretmanager.secretAccessor" >/dev/null
done

# 4. Provision or locate Cloud Filestore NFS instance for /app/data persistence
CREATED_NEW_FILESTORE=0
if [ -z "${NFS_IP:-}" ]; then
  if ! gcloud filestore instances describe "$FILESTORE_NAME" --zone="$ZONE" >/dev/null 2>&1; then
    log "Creating Cloud Filestore NFS instance '$FILESTORE_NAME' in '$ZONE' (this may take a few minutes)..."
    gcloud filestore instances create "$FILESTORE_NAME" \
      --zone="$ZONE" \
      --tier=BASIC_HDD \
      --file-share="name=${FILESTORE_SHARE},capacity=1TB" \
      --network="name=${VPC_NETWORK}"
    CREATED_NEW_FILESTORE=1
  fi
  NFS_IP="$(gcloud filestore instances describe "$FILESTORE_NAME" --zone="$ZONE" --format='value(networks[0].ipAddresses[0])')"
fi

if [ -z "$NFS_IP" ]; then
  fail "Could not resolve Filestore NFS IP for '$FILESTORE_NAME'."
fi
log "Using Filestore NFS location: ${NFS_IP}:/${FILESTORE_SHARE}"

if [ "$CREATED_NEW_FILESTORE" -eq 1 ]; then
  log "IMPORTANT: New Filestore share created. Ensure UID 1000 (container user 'node') owns /${FILESTORE_SHARE}:"
  log "  Mount ${NFS_IP}:/${FILESTORE_SHARE} on a VPC VM and run: sudo mkdir -p /mnt/nfs/uploads && sudo chown -R 1000:1000 /mnt/nfs"
fi

# 5. Deploy to Google Cloud Run with /app/data mounted and single-writer SQLite lock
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

# 6. Bind live APP_URL and verify /api/health
PUBLIC_URL="$(gcloud run services describe "$SERVICE_NAME" --region="$REGION" --format='value(status.url)')"
if [ -n "$PUBLIC_URL" ]; then
  log "Binding APP_URL=${PUBLIC_URL}..."
  gcloud run services update "$SERVICE_NAME" \
    --region="$REGION" \
    --update-env-vars="APP_URL=${PUBLIC_URL}" >/dev/null
  log "Checking health endpoint ${PUBLIC_URL}/api/health..."
  curl -sf "${PUBLIC_URL}/api/health" && echo ""
  log "Deployment complete! Ponnomela Live URL: ${PUBLIC_URL}"
else
  fail "Deployment finished, but status.url could not be retrieved."
fi
