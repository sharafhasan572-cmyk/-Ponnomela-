# Ponnomela (পণ্য মেলা) — Production Packaging & Google Cloud Run Deployment Guide

This guide covers packaging **Ponnomela** with the existing multi-stage `Dockerfile`, configuring `DATA_DIR` for persistent SQLite and uploaded media storage, and deploying the service to **Google Cloud Run** so store data survives container restarts and new revisions.

---

## 1. Storage Architecture & Why `DATA_DIR` Must Be Volume-Mounted

In `server/db.ts` and `server.ts`, Ponnomela reads the `DATA_DIR` environment variable at startup:

| Data Type | Resolved Path when `DATA_DIR=/app/data` | Purpose |
| :--- | :--- | :--- |
| **SQLite Database** | `/app/data/ponnomela.db` (`-wal`, `-shm`) | Users, sessions, addresses, products, categories, coupons, reviews, settings, and orders |
| **Uploaded Media** | `/app/data/uploads/` | Owner-uploaded product and banner images served at `/uploads/*` |

> **Mandatory Persistence Rule for Cloud Run:** Cloud Run container filesystems are **ephemeral**. Any database changes or uploaded images written inside `/app/data` without an attached persistent volume are permanently lost on container scale-down, restart, or redeployment.

> **SQLite Volume Compatibility:** Attach a **Google Cloud Filestore (NFS)** persistent volume at `/app/data`—not Cloud Storage FUSE—because SQLite (`journal_mode = WAL`) relies on POSIX file locking supported by NFS. Additionally, enforce **`--max-instances=1`** so only one server instance writes to `ponnomela.db` at a time.

---

## 2. How the Existing `Dockerfile` Packages Ponnomela

The project's `Dockerfile` uses a two-stage build on `node:22-bookworm-slim` (and `.dockerignore` keeps local `node_modules/`, `dist/`, `data/`, `uploads/`, and `.env*` out of the build context):

1. **Stage 1 (`builder`)**:
   - Installs native C++/Python build tools (`python3`, `make`, `g++`) for `better-sqlite3` if prebuilt binaries are unavailable.
   - Installs dependencies (`npm install`) and builds the Vite frontend (`npm run build`), outputting compiled client assets to `/app/dist` and copying static storefront images to `/app/dist/src/assets/`.
   - Runs `npm prune --omit=dev` so only production dependencies remain.
2. **Stage 2 (`runner`)**:
   - Sets runtime environment defaults: `NODE_ENV=production`, `PORT=8080`, `DATA_DIR=/app/data`.
   - Copies production `node_modules/`, compiled `dist/`, `server.ts`, `server/`, and `src/data/` using `--chown=node:node`.
   - Creates `/app/data` and `/app/data/uploads` owned by `node` (`UID 1000`) with `755` permissions and declares `VOLUME ["/app/data"]`.
   - Switches to non-root `USER node`, exposes port `8080`, and runs `./node_modules/.bin/tsx server.ts` directly as PID 1 so Cloud Run `SIGTERM` shutdown signals close Express cleanly.

### Optional Local Verification Before Cloud Deployment

You can verify the container build and `/app/data` persistence locally using the root `docker-compose.yml` (which maps `./data:/app/data` and sets `DATA_DIR=/app/data`):

```bash
mkdir -p ./data/uploads
# On Linux hosts, match container user node (UID 1000):
chown -R 1000:1000 ./data

export ADMIN_PASSWORD="your-strong-admin-password"
export GEMINI_API_KEY="your-gemini-api-key"

docker compose up -d --build
curl http://localhost:8080/api/health
```

Expected health response:
```json
{ "ok": true, "status": "healthy", "database": "connected" }
```

---

## 3. Google Cloud Prerequisites & Project Setup

1. Install and authenticate the Google Cloud CLI (`gcloud`), select your project (with billing enabled), and set environment variables:

   ```bash
   gcloud auth login
   export PROJECT_ID="YOUR_GCP_PROJECT_ID"
   export REGION="asia-south1"        # Recommended near Bangladesh (or asia-east1)
   export ZONE="${REGION}-a"
   export SERVICE_NAME="ponnomela"
   export REPO_NAME="ponnomela-repo"
   export IMAGE_URI="${REGION}-docker.pkg.dev/${PROJECT_ID}/${REPO_NAME}/${SERVICE_NAME}:latest"

   gcloud config set project "$PROJECT_ID"
   ```

2. Enable the required Google Cloud APIs:

   ```bash
   gcloud services enable \
     run.googleapis.com \
     cloudbuild.googleapis.com \
     artifactregistry.googleapis.com \
     file.googleapis.com \
     secretmanager.googleapis.com
   ```

---

## 4. Provision Persistent Storage (Cloud Filestore NFS)

Create a Filestore instance in the same region and VPC network as your Cloud Run service:

```bash
gcloud filestore instances create ponnomela-fs \
  --zone="$ZONE" \
  --tier=BASIC_HDD \
  --file-share=name="ponnomela_data",capacity=1TB \
  --network=name="default"
```

Fetch the Filestore internal NFS IP address:

```bash
export NFS_IP=$(gcloud filestore instances describe ponnomela-fs \
  --zone="$ZONE" \
  --format="value(networks[0].ipAddresses[0])")

echo "Filestore NFS IP: $NFS_IP"
```

### Ensure NFS Directory Permissions for `UID 1000` (`node`)

Because `Dockerfile` executes as the non-root `node` user (`UID 1000`), ensure the root of the `/ponnomela_data` NFS share allows `UID 1000` to create `ponnomela.db` and `uploads/`. From a small temporary Compute Engine VM on the same `default` VPC:

```bash
sudo apt-get update && sudo apt-get install -y nfs-common
sudo mkdir -p /mnt/ponnomela_data
sudo mount -t nfs "${NFS_IP}:/ponnomela_data" /mnt/ponnomela_data
sudo mkdir -p /mnt/ponnomela_data/uploads
sudo chown -R 1000:1000 /mnt/ponnomela_data
sudo chmod -R 755 /mnt/ponnomela_data
sudo umount /mnt/ponnomela_data
```

---

## 5. Configure Secrets & Environment Variables

Never hardcode passwords or API keys in `Dockerfile` or client code. Store secrets in **Google Secret Manager**:

```bash
# Owner password for Sharaf Hasan's Admin Dashboard (min 8 characters)
printf '%s' '<YOUR_STRONG_ADMIN_PASSWORD>' | \
  gcloud secrets create ponnomela-admin-password --data-file=-

# Gemini API key from Google AI Studio (used server-side only)
printf '%s' '<YOUR_GEMINI_API_KEY>' | \
  gcloud secrets create ponnomela-gemini-key --data-file=-
```

Verify your Cloud Run runtime service account (by default `<PROJECT_NUMBER>-compute@developer.gserviceaccount.com`) has the **Secret Manager Secret Accessor** role (`roles/secretmanager.secretAccessor`) on these secrets:

```bash
export PROJECT_NUMBER=$(gcloud projects describe "$PROJECT_ID" --format="value(projectNumber)")
export RUNTIME_SA="${PROJECT_NUMBER}-compute@developer.gserviceaccount.com"

for SECRET_NAME in ponnomela-admin-password ponnomela-gemini-key; do
  gcloud secrets add-iam-policy-binding "$SECRET_NAME" \
    --member="serviceAccount:${RUNTIME_SA}" \
    --role="roles/secretmanager.secretAccessor"
done
```

| Variable | Value in Cloud Run | Source |
| :--- | :--- | :--- |
| `NODE_ENV` | `production` | Plain environment variable |
| `DATA_DIR` | `/app/data` | Plain environment variable (matches volume mount path) |
| `APP_URL` | `https://<service-url>.run.app` | Set after initial deploy (used for HTTPS origin checks) |
| `ADMIN_PASSWORD` | Secret reference | `ponnomela-admin-password:latest` |
| `GEMINI_API_KEY` | Secret reference | `ponnomela-gemini-key:latest` |

*(Do not manually set `PORT` in Cloud Run—Cloud Run injects `PORT=8080` automatically, which matches `EXPOSE 8080` and `server.ts`.)*

---

## 6. Build and Push the Container Image

Create the Artifact Registry Docker repository (first time only) and build/push using Cloud Build and the existing `Dockerfile`:

```bash
gcloud artifacts repositories create "$REPO_NAME" \
  --repository-format=docker \
  --location="$REGION" \
  --description="Ponnomela Docker images"

gcloud builds submit --tag "$IMAGE_URI" .
```

---

## 7. Deploy to Google Cloud Run with Persistent Volume Mount

Deploy the service with:
- **Second generation (`gen2`) execution environment** (required on Cloud Run for NFS volume mounts)
- Persistent NFS volume `ponnomela-data` mounted at `/app/data`
- `DATA_DIR=/app/data`
- `--max-instances=1` (required for SQLite single-writer locking)
- Direct VPC egress (`--network=default`, `--vpc-egress=private-ranges-only`) to reach Filestore

```bash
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
  --network=default \
  --vpc-egress=private-ranges-only \
  --add-volume="name=ponnomela-data,type=nfs,location=${NFS_IP}:/ponnomela_data" \
  --add-volume-mount="volume=ponnomela-data,mount-path=/app/data" \
  --set-env-vars="NODE_ENV=production,DATA_DIR=/app/data" \
  --set-secrets="ADMIN_PASSWORD=ponnomela-admin-password:latest,GEMINI_API_KEY=ponnomela-gemini-key:latest"
```

After deployment succeeds, retrieve the public HTTPS URL and assign `APP_URL`:

```bash
export PUBLIC_URL=$(gcloud run services describe "$SERVICE_NAME" \
  --region="$REGION" \
  --format="value(status.url)")

echo "Ponnomela Live URL: $PUBLIC_URL"

gcloud run services update "$SERVICE_NAME" \
  --region="$REGION" \
  --update-env-vars="APP_URL=${PUBLIC_URL}"
```

### Deploying via Google Cloud Console UI (Alternative)

1. Navigate to **Cloud Run → Create Service** and select `$IMAGE_URI` from Artifact Registry.
2. Under **Container(s) → Settings**: set **Container port** to `8080`, and under **Execution environment** select **Second generation** (required for NFS mounts).
3. Under **Variables & Secrets**:
   - Add environment variables: `NODE_ENV=production`, `DATA_DIR=/app/data`, and (after first deploy) `APP_URL=<your-run.app-url>`.
   - Reference `ADMIN_PASSWORD` and `GEMINI_API_KEY` from **Secret Manager**.
4. Under **Volumes**: add an **NFS** volume (`ponnomela-data` → `${NFS_IP}:/ponnomela_data`), then under **Volume Mounts** mount it at **`/app/data`**.
5. Under **Networking**: connect to VPC `default` and route **private IP ranges** through the VPC.
6. Under **Revision scaling**: set **Maximum number of instances** to **`1`**.
7. Under **Authentication**: select **Allow public access** (`--allow-unauthenticated`) and click **Create / Deploy**.

---

## 8. Post-Deployment Verification & Persistence Check

1. **Health Endpoint:** Visit `${PUBLIC_URL}/api/health` and verify `{"ok":true,"status":"healthy","database":"connected"}`.
2. **Storefront & WhatsApp:** Verify product images, Android mobile responsiveness, and both WhatsApp order links (`+8801923191973` and `+8801921379332`).
3. **Persistence Across Revisions:**
   - Sign into the Owner Admin Dashboard, upload a test product image (stored under `/app/data/uploads/`), or place and manage a test order (stored in `/app/data/ponnomela.db`).
   - Deploy a new Cloud Run revision (e.g., `gcloud run services update "$SERVICE_NAME" --region="$REGION" --update-env-vars="APP_URL=${PUBLIC_URL}"`).
   - Reload the storefront and Admin Dashboard—your uploaded media, products, customer accounts, and orders will still be present.

---

## 9. Troubleshooting Quick Reference

- **Startup error `EACCES: permission denied` on `/app/data`:** The Filestore NFS share was not chowned to `UID 1000`. Run `chown -R 1000:1000` on the NFS export as shown in Section 4.
- **Container fails to reach Filestore NFS:** Ensure `--network=default` and `--vpc-egress=private-ranges-only` are configured on the Cloud Run service and that the Filestore instance resides in the same region/VPC.
- **`database is locked` errors:** Confirm **Maximum instances** (`--max-instances`) is set to `1` so multiple containers never open `/app/data/ponnomela.db` simultaneously.

---

## 10. Final Production & Container Update Checklist

Before and during every Cloud Run deployment or revision update, confirm:

- [ ] **Filestore NFS Share Initialized (`UID 1000`):** `/ponnomela_data` and `/ponnomela_data/uploads` are owned by `1000:1000` (`node` user in `Dockerfile`).
- [ ] **Gen2 + VPC Egress Enabled:** Service uses `--execution-environment=gen2`, `--network=default`, and `--vpc-egress=private-ranges-only`.
- [ ] **Persistent Volume Mounted at `/app/data`:** Volume `ponnomela-data` (`${NFS_IP}:/ponnomela_data`) is mounted at `/app/data` and `DATA_DIR=/app/data` is set.
- [ ] **Single-Writer SQLite Guard:** `--max-instances=1` is set and **100% of traffic** goes to a single active revision (do not split traffic across two revisions simultaneously, or two containers will write to `ponnomela.db` at once).
- [ ] **Graceful SQLite Checkpoint on Updates:** `server.ts` handles `SIGTERM` by closing HTTP connections and running `db.close()` (checkpointing `-wal` into `ponnomela.db`), and `server/db.ts` sets `busy_timeout = 5000` so brief switchovers during revision updates remain safe.
- [ ] **Future Redeploys Keep Existing Volume:** When deploying a new container image later, pass the same `--add-volume`, `--add-volume-mount`, `DATA_DIR=/app/data`, and `--max-instances=1` flags (or use `gcloud run services update` which preserves existing volume mounts).
- [ ] **Secrets & `APP_URL` Configured:** `ADMIN_PASSWORD` and `GEMINI_API_KEY` are bound from Secret Manager (`Secret Manager Secret Accessor` granted), and `APP_URL` matches your live `https://...run.app` domain.
- [ ] **Health & Smoke Test Passed:** `GET ${PUBLIC_URL}/api/health` returns `200`, and both WhatsApp links (`+8801923191973`, `+8801921379332`), customer order history, and order cancellation work cleanly.

