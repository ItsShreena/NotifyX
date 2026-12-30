# NotifyX â€” Developer Notification Infrastructure Platform

NotifyX is a production-grade, multi-tenant notification infrastructure platform that enables developers to ingest, prioritize, classify, and reliably deliver notifications across In-App, Email, and Push channels with sub-second latency.

---

## ðŸ›ï¸ System Architecture

```
                    External Application / Developer Client
                                       â”‚
                                       â–¼
                   â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
                   â”‚             NotifyX API              â”‚
                   â”‚        (Node.js + Express + WS)      â”‚
                   â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜
                               â”‚              â”‚
                   Ingest &    â”‚              â”‚ BullMQ Job Enqueue
                   Persist     â”‚              â”‚ & Rate Limiting
                               â–¼              â–¼
                   â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”  â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
                   â”‚ PostgreSQL / DB  â”‚  â”‚ Redis / BullMQ â”‚
                   â”‚ (Idempotent Log) â”‚  â”‚  (Job Queue)   â”‚
                   â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜  â””â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”˜
                                                  â”‚
                                                  â–¼
                                         â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
                                         â”‚ Background     â”‚
                                         â”‚ Worker Process â”‚
                                         â””â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”˜
                                                  â”‚
                                                  â–¼
                                      â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
                                      â”‚ AI Notification       â”‚
                                      â”‚ Intelligence Engine   â”‚
                                      â”‚ (Classification & P95)â”‚
                                      â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜
                                                  â”‚
                                                  â–¼
                                      â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
                                      â”‚ Recipient Preference  â”‚
                                      â”‚ Gatekeeper Engine     â”‚
                                      â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜
                                                  â”‚
                                                  â–¼
                                      â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
                                      â”‚ Multi-Channel Adaptersâ”‚
                                      â”‚ â”œâ”€â”€ In-App (WebSocket)â”‚
                                      â”‚ â”œâ”€â”€ Email (Mock/SMTP) â”‚
                                      â”‚ â””â”€â”€ Push (Mock/APNs)  â”‚
                                      â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜
```

---

## ðŸš€ Key Technical Capabilities

1. **Multi-Tenant Application Management**:
   - Developers create isolated applications with granular API keys.
   - API keys are hashed using SHA-256 with high-entropy salt; raw keys are never stored in plaintext.
   - Key rolling and instant revocation with zero downtime.

2. **Asynchronous Ingestion Pipeline**:
   - `POST /api/v1/notifications` validates schema, checks idempotency keys, persists state to PostgreSQL, enqueues the delivery job into Redis BullMQ, and immediately returns `201 Accepted` (sub-15ms response time).

3. **Background Worker & Resilience**:
   - Independent worker process (`npm run worker`) processes notifications concurrently.
   - Priority-aware channel selection automatically routes urgent alerts to multiple channels.
   - Exponential backoff with jitter on transient carrier errors.
   - Dead-letter queue tracking for permanent carrier failures.

4. **Recipient Preferences**:
   - End-users can toggle In-App, Email, and Push preferences by category (`security`, `payments`, `system`, etc.).
   - Explicit channel exclusions act as authoritative gatekeepers without dropping messages.

5. **AI Notification Intelligence**:
   - Analyzes notification content for canonical classification and priority evaluation.
   - Strict safety rule: AI suggestions never downgrade application-specified critical priorities.
   - 100% deterministic local fallback ensures notifications are never dropped if AI provider is unavailable.

6. **Real-Time Delivery & Analytics**:
   - Persistent WebSocket server routes in-app notifications instantly to active browser sessions.
   - Dedicated `AnalyticsService` computes delivery timeline rollups, latency percentiles, error breakdowns, and worker health metrics.

7. **Security & Rate Limiting**:
   - Distributed sliding-window rate limiting backed by Redis with atomic pipelines.
   - Brute-force protection on authentication endpoints.
   - Defense-in-depth HTTP headers (`X-Frame-Options`, `nosniff`, `HSTS`, `CORS` origin whitelisting).
   - Structured security audit logging with automatic credential redaction.

---

## ðŸ› ï¸ Quick Start & Local Development

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment
```bash
cp .env.example .env
```

### 3. Run Development Server
```bash
npm run dev
```
Access the NotifyX developer console at `http://localhost:3000`.

### 4. Run Dedicated Worker (Optional)
```bash
npm run worker
```

### 5. Execute Automated Test Suites
```bash
# Run all multi-channel, analytics, security, and AI tests:
npm run test:channels
npm run test:analytics
npm run test:security
npm run test:ai
```

---

## ðŸ“¦ Production Deployment

For complete production deployment guides (Vercel, Render, Railway, Fly.io, PostgreSQL, and Redis), see [DEPLOYMENT.md](./DEPLOYMENT.md).

---

## âš™ï¸ CI/CD Pipeline (GitHub Actions + Render)

NotifyX uses a single GitHub Actions workflow ([`.github/workflows/ci.yml`](./.github/workflows/ci.yml)) paired with Render Blueprint configuration ([`render.yaml`](./render.yaml)) to validate every pull request and deploy `main` only after all CI checks pass.

### Pipeline Architecture

```
Push / PR to main
        â”‚
        â”œâ”€â”€â–º Frontend Job     (bun install, tsc --noEmit, vite build, dist/ check)
        â”œâ”€â”€â–º Backend Job      (prisma validate, prisma generate, server.ts smoke test)
        â””â”€â”€â–º Test Suite Job   (prisma generate, npm test)
                â”‚
                â”‚  (All 3 jobs must pass + push/manual dispatch on main only)
                â–¼
         Deploy Job (GitHub environment: production)
                â”œâ”€â”€â–º Validate required secrets
                â”œâ”€â”€â–º Trigger Render Deploy Hook (POST, secret never logged)
                â””â”€â”€â–º Poll Production Health Checks
                        â”œâ”€â”€ GET /api/health/live   â†’ HTTP 200 (status: "live")
                        â”œâ”€â”€ GET /api/health/ready  â†’ HTTP 200 (status: "ready")
                        â”œâ”€â”€ GET /api/health        â†’ HTTP 200 (status: "healthy")
                        â””â”€â”€ GET /                  â†’ HTTP 200 (SPA <div id="root">)
```

### Workflow Jobs

| Job | Runs On | What It Validates |
| :--- | :--- | :--- |
| **`frontend`** | Push / PR to `main` | Installs frozen Bun dependencies (`bun.lock`), runs `npm run lint` (`tsc --noEmit`), runs `npm run build` (`vite build`), and verifies `dist/index.html` and `dist/assets/` exist. |
| **`backend`** | Push / PR to `main` | Validates `prisma/schema.prisma`, runs `npm run prisma:generate`, builds static assets, boots `node server.ts` in production mode (fallback DB/queue), verifies `/`, `/api/health/live`, `/api/health/ready`, and `/api/health`, and shuts down cleanly on `SIGTERM`. |
| **`test`** | Push / PR to `main` | Generates Prisma client and executes `npm test` (all 5 automated test suites) without external secrets. Fails strictly if any suite fails. |
| **`deploy`** | Push / `workflow_dispatch` on `main` only | Requires `frontend`, `backend`, and `test` to pass. Triggers the Render Deploy Hook via GitHub Secrets and polls both frontend and backend health endpoints. Fails the workflow if any endpoint stays unhealthy. |

### Required GitHub Secrets

Configure these under **GitHub Repository â†’ Settings â†’ Secrets and variables â†’ Actions** (or inside the **`production`** environment under **Settings â†’ Environments**):

| Secret Name | Required | Description |
| :--- | :---: | :--- |
| `RENDER_DEPLOY_HOOK_URL` | Yes | Render Deploy Hook URL (**Render Dashboard â†’ Service â†’ Settings â†’ Deploy Hook**). Never commit or print this URL. |
| `PRODUCTION_URL` | Yes | Public URL of your deployed NotifyX app (e.g. `https://notifyx.onrender.com`, no trailing slash required). Used for frontend checks and as the default backend URL. |
| `PRODUCTION_API_URL` | No | Set only if the backend API is hosted on a separate origin from the frontend. Defaults to `PRODUCTION_URL`. |

### Render Deployment Setup (Avoiding Duplicate Deploys)

1. Connect the repository in Render (either via **New â†’ Blueprint** using [`render.yaml`](./render.yaml) or **New â†’ Web Service**).
2. Confirm **Auto-Deploy** is turned **Off** (`autoDeployTrigger: off` in `render.yaml`). This ensures pushes to `main` only deploy after GitHub Actions CI passes â€” preventing duplicate deployments.
3. Verify service settings:
   - **Runtime:** `Node` (with `NODE_VERSION=22`)
   - **Build Command:** `NODE_ENV=development bun install --frozen-lockfile && npm run prisma:generate && npm run build`
   - **Start Command:** `npm start` (`node server.ts`)
   - **Health Check Path:** `/api/health/ready`
4. Configure runtime secrets directly in the **Render Dashboard â†’ Environment**:
   - Required: `DATABASE_URL`, `JWT_SECRET` (32+ random chars), `FRONTEND_URL`
   - Optional: `REDIS_URL`, `GEMINI_API_KEY`, `AI_MODEL`
   - `STRICT_CONFIG=true` is enabled in `render.yaml` to prevent production boot with insecure defaults.
5. Run database migrations using `npm run prisma:deploy` before releasing schema changes (on paid Render plans, you can uncomment `preDeployCommand: npm run prisma:deploy` in `render.yaml`; on the free plan, run `npx prisma migrate deploy` from your machine against the production `DATABASE_URL`).

### Monitoring Deployments

- **GitHub Actions:** Open the **Actions** tab â†’ **NotifyX CI/CD** to inspect job logs, annotations (`::error::`), and health-check polling results.
- **Render Dashboard:** Check **Events** and **Logs** for build output, startup `NotifyX Config Audit` summary, and `/api/health/ready` probe status.
- **Manual Check:** Open `https://<your-render-url>/api/health` to confirm `status: "healthy"`, `database`, `redis`, `queue.engine`, and `worker`.

### Security Controls in CI/CD

- Least-privilege `permissions: contents: read`.
- All third-party actions pinned to full 40-character commit SHAs (`actions/checkout`, `actions/setup-node`, `oven-sh/setup-bun`, `actions/cache`).
- Secrets are injected solely via `env:` blocks, never interpolated directly into shell scripts or printed to logs.
- `.env*` files (except `.env.example`) are excluded via `.gitignore`.
- Superseded PR runs cancel automatically; in-flight `main` deployments are protected from cancellation.

### Troubleshooting

- **`Missing required GitHub Secret` in `deploy`:** Add `RENDER_DEPLOY_HOOK_URL` and `PRODUCTION_URL` in GitHub Repository/Environment Secrets.
- **`Render deploy hook trigger failed with HTTP 401/404`:** Regenerate the Deploy Hook URL in Render and update `RENDER_DEPLOY_HOOK_URL`.
- **`Production health checks failed after 20 attempts`:** Check Render **Logs** for build failures, `STRICT_CONFIG` startup errors (e.g. `JWT_SECRET` < 32 chars or missing `DATABASE_URL`), or unreachable PostgreSQL causing `/api/health/ready` to return HTTP `503`. If Render Free tier takes longer than ~5 minutes on a cold build, increase `MAX_ATTEMPTS` in `.github/workflows/ci.yml`.
- **Note on old deploy passing health check immediately:** Render Deploy Hooks trigger asynchronously and do not block until the new container finishes building. Always confirm the new commit SHA appears in **Render â†’ Events** alongside the passing GitHub Actions run.
