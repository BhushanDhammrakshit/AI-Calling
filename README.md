# AI Calling SaaS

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

## Run locally

1. Copy `.env.example` to `.env` and replace JWT secrets.
2. Install dependencies: `npm install`
3. Start infrastructure: `docker compose up postgres redis`
4. Generate Prisma client: `npm run prisma:generate`
5. Create the database migration: `npm run prisma:migrate`
6. Seed roles and permissions: `npm run prisma:seed -w @ai-calling/api`
7. Start the API: `npm run dev:api`
8. Start the frontend: `npm run dev:web`
9. Optionally start the worker: `npm run dev:worker`

API documentation: `http://localhost:3001/docs`

Frontend: `http://localhost:5173`

## Environment variables

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string |
| `REDIS_URL` | Redis connection string |
| `JWT_ACCESS_SECRET` | Access-token signing secret, at least 32 characters |
| `JWT_REFRESH_SECRET` | Refresh-token signing secret, at least 32 characters |
| `JWT_ACCESS_TTL` | Access-token lifetime, for example `15m` |
| `JWT_REFRESH_TTL` | Reserved refresh-token lifetime configuration |
| `CORS_ORIGIN` | Comma-separated frontend origins |
| `PORT` | API port |
| `VITE_API_URL` | Browser-visible API base URL |

Never commit `.env` or real credentials. Production deployments should use Azure Key Vault.

## Authentication

- Business registration creates a tenant and assigns the Business Owner role.
- Login verifies tenant status and password.
- Refresh tokens are stored as SHA-256 hashes and revoked when rotated.
- Password reset responses do not disclose whether an account exists.
