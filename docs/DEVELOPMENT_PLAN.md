# Development Plan

## Phase 1 - Foundation

- [x] Monorepo structure
- [x] React dashboard and auth shell
- [x] NestJS API foundation
- [x] PostgreSQL/Prisma schema foundation
- [x] Tenant-scoped customer operations
- [x] Argon2id authentication
- [x] JWT access and refresh tokens
- [x] Role and permission seed
- [x] Redis/BullMQ worker foundation
- [x] Docker Compose local dependencies
- [ ] Database migration verification against a clean database
- [x] Automated tenant-isolation tests for customer data access

## India MVP - implementation status

- [x] Signup and invitation acceptance
- [x] Customer management and CSV import
- [x] Consent source and opt-out gates
- [x] Draft campaigns and manual start
- [x] Exotel outbound call queue and Sarvam speech/chat bridge
- [x] Call history, follow-ups, and payment commitments
- [ ] Run end-to-end integration against Exotel/Sarvam test credentials
- [ ] Verify database migration deployment in Docker
- [ ] Add email delivery for team invitations and password recovery
- [ ] Add billing/provider integration and production deployment controls

Real calls require provider credentials and publicly reachable HTTPS/WSS endpoints; they are not exercised by local builds or automated tests. The default local build stores no call recordings or transcripts.
