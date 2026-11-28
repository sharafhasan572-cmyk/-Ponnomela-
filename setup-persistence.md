# Ponnomela Persistent Storage Setup (`DATA_DIR`)

Ponnomela stores all transactional data and uploaded media on the local POSIX filesystem (`server/db.ts`):

- **SQLite Database:** `<DATA_DIR>/ponnomela.db` (along with `-wal` and `-shm` journal files)
- **Uploaded Product & Banner Media:** `<DATA_DIR>/uploads` (served publicly at `/uploads/*`)

Because container filesystems are ephemeral and reset when a container is recreated or redeployed, production deployments must configure `DATA_DIR` to point to a persistent directory such as `/app/data` and map that exact directory to a persistent volume.

---

## 1. Configuring `DATA_DIR`

Set `DATA_DIR` to a **directory path only** (do not include `ponnomela.db` in the value):

```env
DATA_DIR=/app/data
```

- When `DATA_DIR=/app/data` is set, Ponnomela creates `/app/data` and `/app/data/uploads` automatically on startup if they do not exist.
- If `DATA_DIR` is left blank in local development, the server defaults to `./data` for SQLite and `./uploads` for uploaded media.

---

## 2. Mapping a Persistent Volume in `docker-compose.yml`

The root `docker-compose.yml` maps your local `./data` folder to `/app/data` inside the container:

```yaml
services:
  ponnomela:
    build:
      context: .
      dockerfile: Dockerfile
    container_name: ponnomela-app
    ports:
      - "8080:8080"
    environment:
      NODE_ENV: production
      PORT: "8080"
      DATA_DIR: /app/data
      APP_URL: "${APP_URL:-http://localhost:8080}"
      ADMIN_PASSWORD: "${ADMIN_PASSWORD:-}"
      GEMINI_API_KEY: "${GEMINI_API_KEY:-}"
    volumes:
      - ./data:/app/data
    restart: unless-stopped
```

> **Permissions (Linux hosts):** The `Dockerfile` runs as the non-root `node` user (`UID 1000`). Ensure the host `./data` directory is writable by `UID 1000`:
> ```bash
> mkdir -p ./data/uploads && chown -R 1000:1000 ./data
> ```

---

## 3. Starting & Verifying Persistence

1. Build and start the container in the background:
   ```bash
   docker compose up -d --build
   ```
2. Open the **Ponnomela Admin Dashboard → Settings & Deploy**, configure your store WhatsApp numbers, or upload a product photo.
3. Restart or recreate the container to confirm data survives:
   ```bash
   docker compose down
   docker compose up -d
   ```
4. Reload the storefront and Admin Dashboard—your products, uploaded photos, customer accounts, orders, and store settings will remain intact inside `./data`.

---

## 4. Mandatory Production Requirement (Google Cloud Run)

- **Mandatory Volume Mount on Cloud Run:** Container filesystems on Google Cloud Run are ephemeral. In any production Cloud Run deployment, you **must** attach a persistent **Google Cloud Filestore (NFS)** volume mounted at **`/app/data`** (matching `DATA_DIR=/app/data`), writable by `UID 1000`, and deploy with `--max-instances=1`. Deploying without a mounted `/app/data` volume will wipe SQLite orders, accounts, and uploaded media whenever the container scales down, restarts, or deploys a new revision. See **`DEPLOYMENT.md`** for exact `gcloud` commands.
- **Single Writer Rule:** Because SQLite is file-based (`WAL` mode), run only **one** container replica (`replicas: 1` / `--max-instances=1`) against a given `DATA_DIR` volume at a time to avoid file-locking contention.
- **Backups:** With `DATA_DIR=/app/data`, backing up `/app/data` captures both `ponnomela.db` and every uploaded file under `uploads/`.

