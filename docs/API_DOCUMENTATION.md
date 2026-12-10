# API Documentation

Swagger is available at `/docs` when the API is running.

## Authentication

- `POST /api/auth/register`
- `POST /api/auth/login`
- `POST /api/auth/accept-invitation`
- `POST /api/auth/refresh`
- `POST /api/auth/forgot-password`
- `POST /api/auth/reset-password`

## Customers

- `GET /api/customers`
- `GET /api/customers/:id`
- `POST /api/customers`
- `POST /api/customers/import` (up to 500 records)
- `PUT /api/customers/:id`
- `DELETE /api/customers/:id`

## Dashboard

- `GET /api/dashboard/summary`
- `GET /api/dashboard/call-analytics`
- `GET /api/dashboard/payment-analytics`
- `GET /api/campaigns`
- `POST /api/campaigns`
- `POST /api/campaigns/:id/start`
- `GET /api/calls`
- `GET /api/follow-ups`
- `POST /api/follow-ups`
- `PATCH /api/follow-ups/:id`
- `GET /api/payment-commitments`
- `POST /api/payment-commitments`
- `PATCH /api/payment-commitments/:id`
- `GET /api/team`
- `POST /api/team/invitations`
- `POST /api/providers/exotel/callback` (signed provider callback)

All protected routes require `Authorization: Bearer <access-token>`. The tenant is derived exclusively from the verified JWT payload.

Customers must have `consentStatus: "CONSENTED"`, a recorded consent source, and no opt-out timestamp to be included in a campaign. Campaigns are drafts until explicitly started by an authenticated user. Exotel/Sarvam credentials and public HTTPS/WSS endpoints must be configured before starting calls. Customer import request bodies use `{ "customers": [...] }`; call transcripts and recordings are not persisted.
