# Architecture

Phase 1 uses an initially modular monolith with clear NestJS module boundaries:

- `auth`: registration, login, refresh, password recovery
- `tenants`: authenticated tenant context and tenant-aware data access
- `customers`: tenant-scoped customer operations
- `dashboard`: tenant dashboard summaries
- `prisma`: PostgreSQL data access

The React frontend is an independent Vite application. The worker is a separate process for future BullMQ campaign jobs. Redis is not used for the PostgreSQL source of truth.
