# Ponnomela (পণ্য মেলা) — Production Security Summary

This document summarizes the verified security controls protecting the **Ponnomela** application for production deployment on Google Cloud Run (`tsc --noEmit` passing, `bun audit` reporting `0` vulnerabilities across `263` packages).

---

## 1. Checkout Endpoint Validation (`POST /api/orders`)
- **Strict Payload & Format Checks:** Validates cart bounds (`1–30` line items, integer quantities `1–50`), customer name (`2–120` chars), 11-digit Bangladesh mobile numbers (`isValidBdPhone`), 64-district Bangladesh locations (`isValidBdLocation`), delivery address (`5–400` chars), text-only delivery instructions (`<= 400` chars), and variant labels (`<= 80` chars).
- **Server-Authoritative Pricing & Stock:** Client-supplied prices, discounts, and totals are ignored. Unit prices, vendor commissions, coupon rules, delivery charges, and stock deductions execute inside an atomic SQLite `db.transaction` using parameterized `?` queries.
- **Abuse & Gateway Guards:** Enforces per-IP rate limiting (`orderLimiter`, 20 requests / 15 min), rejects unconfigured online payment gateways (`bKash`, `Nagad`, `SSLCommerz`) with HTTP `400` until live merchant keys are configured, and restricts order tracking/cancellation to authenticated owners/admins or exact checkout mobile number verification.

## 2. Admin Dashboard Route Protection (`server/auth.ts`, `server.ts`)
- **Mandatory Role Authorization:** Every `/api/admin/*` endpoint (`/overview`, `/products`, `/upload`, `/orders`, `/categories`, `/banners`, `/coupons`, `/customers`, `/settings`, `/ai/copywrite`) enforces `requireAdmin` (server-verified SHA-256 session token + `role === 'admin'`; unauthenticated requests return `401`). Customer `/api/account/*` routes enforce `requireAuth` scoped to `req.user.id`.
- **Credential & Session Security:** Passwords are salted per user (`16` random bytes) and hashed with `crypto.scryptSync` using constant-time `crypto.timingSafeEqual`. Auth tokens remain in JS memory and `HttpOnly; Secure; SameSite=None; Partitioned` cookies (never in `localStorage`), with same-origin checks protecting cookie mutations including logout.
- **Upload & Input Confinement:** `/api/admin/upload` requires `requireAdmin`, restricts uploads to PNG/JPEG/WebP under `5 MB`, generates `crypto.randomUUID()` filenames, and enforces a `path.resolve` boundary check inside `uploadsDir`. Admin numeric inputs require finite positive/non-negative values, and media URLs are filtered by `isSafeMediaUrl` and `SafeImage.tsx`.

## 3. Environment Variables & Production Persistence (`server/db.ts`, `Dockerfile`, `deploy.sh`)
- **Server-Only Secrets:** `ADMIN_PASSWORD` and `GEMINI_API_KEY` are read solely from server-side `process.env`, excluded from Docker build contexts via `.dockerignore`, never hardcoded in source files, and bound from Google Secret Manager at runtime (`roles/secretmanager.secretAccessor`).
- **Persistent Storage (`DATA_DIR`):** Setting `DATA_DIR=/app/data` isolates `ponnomela.db` (`/app/data/ponnomela.db`) and uploaded media (`/app/data/uploads`) inside the Cloud Filestore NFS mount (`--execution-environment=gen2`, `UID 1000` permissions, `--max-instances=1`), verifies `R_OK | W_OK` on startup, and checkpoints SQLite WAL cleanly via `db.close()` on `SIGTERM`.
- **Origin Configuration:** `APP_URL` is bound to the live `https://...run.app` service URL so HTTPS origin checks match the production domain, and `./validate_deployment.sh` verifies mount point writability, database health, and required environment variables inside the container.
