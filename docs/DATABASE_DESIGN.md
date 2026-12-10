# Database Design

Phase 1 uses a shared PostgreSQL database with tenant-based logical isolation.

## Tenant-owned entities

`Customer`, `User`, and `RefreshToken` carry `tenantId`. JWT claims supply the tenant identity; client-supplied tenant values are never authorization inputs.

## Isolation

Tenant-aware services add `tenantId` to reads and mutations. Update and archive operations use `findFirst`, `updateMany`, or equivalent tenant predicates so cross-tenant IDs cannot modify records.

PostgreSQL RLS is a defense-in-depth enhancement for later phases and will be added only after application isolation is tested.

## Foundation indexes

- `Tenant.slug`
- `User(tenantId, email)`
- `RefreshToken(tenantId, userId)`
- `Customer(tenantId)`
- `Customer(tenantId, mobileNumber)`
- `Customer(tenantId, paymentStatus)`
