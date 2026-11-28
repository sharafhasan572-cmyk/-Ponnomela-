# Ponnomela (পণ্য মেলা) — Google Cloud Run Deployment Guide

This guide explains how to containerize **Ponnomela** with the included `Dockerfile` and deploy it to **Google Cloud Run** using a persistent volume mounted at `/app/data` (configured via `DATA_DIR=/app/data`).

---

## 1. How `DATA_DIR` Works in Ponnomela

In `server/db.ts`, Ponnomela reads `process.env.DATA_DIR` on startup to determine where all persistent state is written:

- **SQLite database:** `<DATA_DIR>/ponnomela.db` (plus `-wal` and `-shm` journal files)
- **Uploaded product & banner photos:** `<DATA_DIR>/uploads` (served at `/uploads/*`)

When you set `DATA_DIR=/app/data`:
- SQLite reads and writes `/app/data/ponnomela.db`.
- Uploaded images are saved to `/app/data/uploads/`.

> **Mandatory for Production Persistence:** Cloud Run container filesystems are ephemeral—any data written inside the container without an attached persistent volume is lost on cold starts, scaling events, or new deployments. You **must** map a persistent volume to `/app/data` (matching `DATA_DIR=/app/data`) when deploying Ponnomela to Cloud Run in production.

> **Required Filesystem & Concurrency Settings for SQLite:** Mount a **Google Cloud Filestore (NFS)** volume at `/app/data` (rather than Cloud Storage FUSE), because SQLite `WAL` mode requires POSIX file locking that NFS provides and object storage FUSE does not. Keep **maximum instances set to `1`** (`--max-instances=1`) so only one server process writes to `ponnomela.db` at a time.

---

## 2. Prerequisites

1. A Google Cloud project with **Billing**, **Cloud Run API**, **Cloud Build API**, **Artifact Registry API**, **Secret Manager API**, and **Filestore API** enabled.
2. Google Cloud CLI (`gcloud`) installed and authenticated:
   ```bash
   gcloud auth login
   gcloud config set project YOUR_PROJECT_ID
   ```
3. Set shell variables for convenience (replace placeholders with your values):
   ```bash
   export PROJECT_ID="YOUR_PROJECT_ID"
   export REGION="asia-south1"          # or asia-east1 (close to Bangladesh)
   export SERVICE_NAME="ponnomela"
   export REPO_NAME="ponnomela-repo"
   export IMAGE_URI="${REGION}-docker.pkg.dev/${PROJECT_ID}/${REPO_NAME}/${SERVICE_NAME}:latest"
   ```

---

## 3. Create a Persistent Volume (Cloud Filestore NFS)

Create a Filestore instance in the same region and VPC network as your Cloud Run service:

```bash
gcloud filestore instances create ponnomela-fs \
  --zone="${REGION}-a" \
  --tier=BASIC_HDD \
  --file-share=name="ponnomela_data",capacity=1TB \
  --network=name="default"
```

Retrieve the Filestore internal IP address (needed when mounting the NFS share in Cloud Run):

```bash
export NFS_IP=$(gcloud filestore instances describe ponnomela-fs \
  --zone="${REGION}-a" \
  --format="value(networks[0].ipAddresses[0])")
echo "Filestore NFS IP: $NFS_IP"
```

> **Permissions note:** The `Dockerfile` runs as the non-root `node` user (`UID 1000`). On a newly created Filestore NFS export, ensure `/ponnomela_data` is writable by `UID 1000` (e.g., `chown 1000:1000` from an administrative GCE VM on the same VPC).

---

## 4. Store Secrets Securely (Never Hardcode Secrets)

Store your real `ADMIN_PASSWORD` and `GEMINI_API_KEY` in **Google Secret Manager** (replace `<YOUR_...>` with your own values):

```bash
# Owner password for Sharaf Hasan's Admin Dashboard (minimum 8 characters)
printf '%s' '<YOUR_STRONG_ADMIN_PASSWORD>' | \
  gcloud secrets create ponnomela-admin-password --data-file=-

# Gemini API key from Google AI Studio (used server-side only)
printf '%s' '<YOUR_GEMINI_API_KEY>' | \
  gcloud secrets create ponnomela-gemini-key --data-file=-
```

Grant your Cloud Run runtime service account permission to read those secrets (`Secret Manager Secret Accessor`).

---

## 5. Build & Push the Docker Image

Create an Artifact Registry repository (once) and build using the `Dockerfile`:

```bash
gcloud artifacts repositories create "$REPO_NAME" \
  --repository-format=docker \
  --location="$REGION"

gcloud builds submit --tag "$IMAGE_URI" .
```

The `Dockerfile` performs a two-stage build:
1. Installs dependencies, compiles the Vite client into `dist/` (including `dist/src/assets/images/`), and prepares production runtime files.
2. Runs `./node_modules/.bin/tsx server.ts` on `PORT=8080` with `NODE_ENV=production` and `DATA_DIR=/app/data`.

---

## 6. Deploy to Cloud Run with the `/app/data` Volume Mount

Deploy the service with Direct VPC Egress (so Cloud Run can reach the Filestore NFS IP), mount the NFS share at `/app/data`, set `DATA_DIR=/app/data`, and lock max instances to `1`:

```bash
gcloud run deploy "$SERVICE_NAME" \
  --image="$IMAGE_URI" \
  --region="$REGION" \
  --platform=managed \
  --execution-environment=gen2 \
  --allow-unauthenticated \
  --port=8080 \
  --memory=1Gi \
  --cpu=1 \
  --max-instances=1 \
  --network=default \
  --vpc-egress=private-ranges-only \
  --add-volume="name=ponnomela-data,type=nfs,location=${NFS_IP}:/ponnomela_data" \
  --add-volume-mount="volume=ponnomela-data,mount-path=/app/data" \
  --set-env-vars="NODE_ENV=production,DATA_DIR=/app/data" \
  --set-secrets="ADMIN_PASSWORD=ponnomela-admin-password:latest,GEMINI_API_KEY=ponnomela-gemini-key:latest"
```

After deployment finishes, fetch your public HTTPS URL and set `APP_URL` on the service so server-side origin checks match your live domain:

```bash
export PUBLIC_URL=$(gcloud run services describe "$SERVICE_NAME" \
  --region="$REGION" \
  --format="value(status.url)")

echo "Public URL: $PUBLIC_URL"

gcloud run services update "$SERVICE_NAME" \
  --region="$REGION" \
  --update-env-vars="APP_URL=${PUBLIC_URL}"
```

### Configuring via Google Cloud Console UI (Alternative)

1. Open **Google Cloud Console → Cloud Run → Create Service** (or **Edit & Deploy New Revision**).
2. Select your built container image from Artifact Registry.
3. Under **Container(s) → Container port**, set `8080`, and set **Execution environment** to **Second generation** (required for NFS mounts).
4. Under **Container(s) → Variables & Secrets**:
   - Add environment variables: `NODE_ENV=production`, `DATA_DIR=/app/data`, and `APP_URL=<your-run.app-url>`.
   - Reference secrets from Secret Manager for `ADMIN_PASSWORD` and `GEMINI_API_KEY`.
5. Under **Volumes**, click **Add Volume** → select **NFS** (`ponnomela-data` pointing to `<NFS_IP>:/ponnomela_data`), then under **Volume Mounts** mount `ponnomela-data` at **`/app/data`**.
6. Under **Networking**, connect to VPC `default` (`private-ranges-only` egress) so the container can reach Filestore.
7. Under **Revision scaling**, set **Maximum number of instances** to **`1`**.
8. Under **Authentication**, choose **Allow unauthenticated invocations** for a public storefront and click **Deploy**.

---

## 7. Verify Live Deployment & Persistence

1. **Health Check:** Open `${PUBLIC_URL}/api/health` and confirm:
   ```json
   { "ok": true, "status": "healthy", "database": "connected" }
   ```
2. **Test Storefront & WhatsApp:** Verify both WhatsApp order numbers (`+8801923191973` and `+8801921379332`), mobile layout, customer login, order placement, and order cancellation.
3. **Verify Volume Persistence:** Place a test order or upload a product photo in the Admin Dashboard, deploy a new Cloud Run revision, and confirm the order and image remain intact in `/app/data/ponnomela.db` and `/app/data/uploads`.
