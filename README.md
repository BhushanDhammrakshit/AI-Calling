# PromiseLine

Production-oriented monorepo for a multi-tenant AI voice calling platform.

## Phase 1 scope

- React and TypeScript SaaS dashboard shell
- NestJS REST API with Swagger
- PostgreSQL and Prisma
- Tenant-scoped customer API
- Argon2id passwords
- JWT access tokens and rotating refresh tokens
- Role and permission seed data
- Redis and BullMQ worker foundation
- Docker Compose development environment

## Run locally with Docker

1. Copy `.env.example` to `.env` and replace the JWT secrets with unique random values. To provision a platform administrator, also set `SUPER_ADMIN_EMAIL` and a unique `SUPER_ADMIN_PASSWORD` (at least 16 characters); never commit these values.
2. Start the app: `docker compose up --build`
3. Open `http://localhost:5173/register` and create the first Business Owner account.

The API container applies pending migrations and seeds the built-in roles at startup. PostgreSQL data is kept in the `postgres-data` volume.
When both Super Admin environment values are configured, startup seeding creates or updates that account in the `platform-admin` workspace. Sign in with that email and password to open `/admin`. Password changes configured through the environment revoke that account's existing refresh tokens. If the configured email already belongs to a different tenant, startup fails instead of promoting that account.

## Run services separately

1. Copy `.env.example` to `.env` and replace the JWT secrets.
2. Install dependencies: `npm install`
3. Start infrastructure: `docker compose up postgres redis`
   PostgreSQL is available to host-run services on port `5434`; Compose services use the internal port `5432`.
4. Generate the Prisma client: `npm run prisma:generate`
5. Apply migrations: `npm run prisma:migrate`
6. Seed roles and permissions: `npm run prisma:seed -w @ai-calling/api`
7. Start the API, frontend, and worker in separate terminals with `npm run dev:api`, `npm run dev:web`, and `npm run dev:worker`.

API documentation: `http://localhost:3001/docs`

Frontend: `http://localhost:5173`

## Deploy the frontend to Vercel

1. Import this repository into Vercel and leave the **Root Directory** set to the repository root (`.`). The root npm workspace and `package-lock.json` are needed to install and build the frontend.
2. Set the project environment variable `VITE_API_URL` to the public API base URL, including `/api` and with no trailing slash (for example, `https://api.example.com/api`). This value is bundled into the frontend at build time.
3. Deploy. The root `vercel.json` builds `@ai-calling/web`, publishes `apps/web/dist`, and routes frontend paths to the SPA entry point.
4. Add the deployed Vercel origin (for example, `https://your-project.vercel.app`) to the API's `CORS_ORIGIN`. If using Vercel preview deployments, configure their origins too.

The frontend deployment does not host the API, database, or worker. Deploy those separately and do not put server-side secrets in `VITE_*` variables.

## MVP workflows

- Register and sign in at `/register` and `/login`.
- Add customers or import a CSV (required headers: `customerName,mobileNumber`; optional headers: `email,preferredLanguage,contractNumber,pendingAmount,dueDate,consentStatus,consentSource`). Consent defaults to unverified. A consent source is required to mark a customer as consented.
- Create a draft campaign and manually start it. Only customers with recorded consent who have not opted out are eligible.
- View call history with persisted transcripts, summaries, outcomes, and timestamps. Actionable call outcomes automatically create linked follow-ups, and extracted payment promises create commitments when a valid amount and promise date are available.
- Open **Developer API** from the landing page or workspace to create an API key, upload MP3/WAV audio, inspect usage, and integrate prerecorded outbound batches using the `/api/v1/call-batches` endpoints. Store keys securely and obtain explicit consent from every recipient.
- Choosing the Developer API sign-up creates a separate `DEVELOPER_API` account. It gets only the API workspace in the dashboard and cannot access business workspace routes; standard registrations remain `BUSINESS` accounts.
- Record follow-ups and payment commitments manually, and invite workspace users from Team. Invitations are one-time links that expire after 24 hours; email delivery is not configured, so share them through a trusted channel.

## Plivo and Sarvam setup

Real calling is disabled until the Plivo and Sarvam values in `.env.example` are configured. Plivo requires an Auth ID, Auth Token, and a voice-enabled caller ID. Sarvam requires an API subscription key. Do not paste secrets into source files or chat.

Plivo must be able to reach both public endpoints: `AGENTSTREAM_PUBLIC_URL` must be a public `wss://` URL forwarding to worker port `3002`, and `API_PUBLIC_URL` must be a public `https://` URL forwarding to API port `3001`. A local Docker port is not public; use a trusted TLS tunnel or deployment proxy for provider testing. Set `WEB_PUBLIC_URL` to the address where invitees can reach the frontend.

For a Vercel API deployment, apply pending database migrations before using audio test batches: `npx prisma migrate deploy --schema apps/api/prisma/schema.prisma` with `DATABASE_URL` set to the production database.

Campaigns can be started manually 24 hours a day. Call recording is disabled; audio is streamed for live conversation and the conversation transcript and AI summary are persisted. The app enforces its own recorded-consent and opt-out flags, but does not check telecom DND registries or verify provider/regulatory registrations. Confirm the applicable consent, DND, telecom, and privacy requirements before making real calls.

The Developer API supports prerecorded audio playback and reports provider call status/duration; it does not record or transcribe the recipient. New audio uploads are stored in a private Cloudflare R2 bucket; the database stores object keys and metadata. Configure the `R2_*` variables in `.env` using S3 credentials scoped to the bucket. Audio is served through the API using short-lived signed URLs; keep the bucket private. Existing assets with local filesystem paths continue to use their original local files.

### Render AgentStream

Deploy the root `render.yaml` blueprint as a **Web Service**. It builds `apps/worker/Dockerfile` and uses Render's `PORT`; set `AGENTSTREAM_PUBLIC_URL` to the resulting public `wss://<service>.onrender.com/agent` URL. Configure `DATABASE_URL`, a reachable managed `REDIS_URL` (never localhost), `API_PUBLIC_URL`, `AGENTSTREAM_SECRET`, the three `PLIVO_*` values, and `SARVAM_API_KEY` in Render's environment. Set `WORKER_REGION` and `REDIS_REGION` to the deployed regions; the worker logs a warning when the values are missing or differ. Keep Redis and the AgentStream worker co-located to avoid cross-region call-context latency. Apply pending database migrations (including `20261216100000_add_tenant_stt_language`, `20261216140000_call_ai_turn_logs`, `20261228180000_audio_test_call_batches`, `20261228210000_developer_api`, and `20261228220000_developer_api_account_type`) before deploying. Keep `SARVAM_STT_MODE=legacy` when realtime STT access is unavailable; set it to `realtime` only for an account authorized for that endpoint. Choose `auto`, `mr-IN`, `hi-IN`, or `en-IN` per tenant under Business Profile → Speech recognition language. Leave `SARVAM_STT_DUMP_AUDIO=false` except for temporary audio debugging.

The default worker entry point starts the call worker and AgentStream in the same process, so it can reuse the in-memory STT prewarm socket. If you split those services into separate processes, do not enable `agentStreamInSameProcess` when creating the call worker; the prewarm registry is process-local and cannot be shared through Redis.

## Environment variables

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string |
| `REDIS_URL` | Redis connection string |
| `WORKER_REGION` | Optional worker region label for checking Redis locality; falls back to `RENDER_REGION` |
| `REDIS_REGION` | Optional Redis region label used to warn about cross-region deployment |
| `JWT_ACCESS_SECRET` | Access-token signing secret, at least 32 characters |
| `JWT_REFRESH_SECRET` | Refresh-token signing secret, at least 32 characters |
| `JWT_ACCESS_TTL` | Access-token lifetime, for example `15m` |
| `JWT_REFRESH_TTL` | Reserved refresh-token lifetime configuration |
| `SUPER_ADMIN_EMAIL`, `SUPER_ADMIN_PASSWORD` | Optional platform administrator credentials; both are required to provision the Super Admin account during seeding |
| `SUPER_ADMIN_NAME` | Optional display name for the bootstrapped platform administrator |
| `CORS_ORIGIN` | Comma-separated frontend origins; `http://localhost:5173` is always allowed |
| `PORT` | API port |
| `VITE_API_URL` | Browser-visible API base URL |
| `API_PUBLIC_URL` | Public HTTPS API URL used for Plivo callbacks |
| `R2_ACCOUNT_ID`, `R2_BUCKET_NAME` | Cloudflare account and private R2 bucket for uploaded audio |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | R2 S3 API credentials with access limited to the audio bucket |
| `R2_ENDPOINT` | Optional R2 S3 endpoint override |
| `WEB_PUBLIC_URL` | Frontend URL used to construct team invitations |
| `PLIVO_AUTH_ID`, `PLIVO_AUTH_TOKEN` | Plivo account credentials |
| `PLIVO_CALLER_ID` | Plivo voice-enabled caller ID |
| `PLIVO_CALLBACK_SECRET` | Random secret used to sign Plivo callback URLs |
| `AGENTSTREAM_PUBLIC_URL`, `AGENTSTREAM_SECRET` | Public AgentStream WSS endpoint and signing secret |
| `SARVAM_API_KEY` | Sarvam subscription key for live speech and chat |
| `SARVAM_STT_MODE` | `legacy` or `realtime`; defaults to `legacy` |
| `SARVAM_STT_LANGUAGE_CODE` | Fallback STT language (`auto`, `unknown`, `mr-IN`, etc.); tenant profile setting takes precedence |
| `SARVAM_TTS_MODEL`, `SARVAM_TTS_SPEAKER` | TTS model and compatible speaker; defaults to `bulbul:v4-flash` and `shubh_enhi_ads` |
| `SARVAM_STT_DUMP_AUDIO` | Set to `true` to save decoded 16 kHz PCM as per-call WAV files |
| `SARVAM_STT_AUDIO_DUMP_DIR` | Optional directory for STT WAV debug files |
| `SARVAM_CHAT_MAX_TOKENS` | Sarvam chat output-token limit; defaults to `1200` |
| `CALL_SILENCE_TIMEOUT_MS` | Customer silence timeout in milliseconds (bounded to 5–10 seconds; defaults to 8 seconds). The assistant asks once for a response, then ends the call as `NO_RESPONSE` if silence continues. |

Never commit `.env` or real credentials. Production deployments should use Azure Key Vault.

## Authentication

- Business registration creates a tenant and assigns the Business Owner role.
- Login verifies tenant status and password.
- Refresh tokens are stored as SHA-256 hashes and revoked when rotated.
- Password reset responses do not disclose whether an account exists.
