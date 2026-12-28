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
- `POST /api/providers/plivo/answer` (signed Plivo Answer XML endpoint)
- `POST /api/providers/plivo/callback` (signed Plivo call-status callback)
- `POST /api/providers/plivo/test-call-batches` (authenticated, explicit consent required)
- `GET /api/providers/plivo/test-call-batches`
- `GET /api/providers/plivo/test-call-batches/:batchId`
- `POST /api/providers/plivo/test-call-batches/:batchId/start-next`
- `POST /api/providers/plivo/test-call-batches/status` (signed Plivo status callback)

All protected routes require `Authorization: Bearer <access-token>`. The tenant is derived exclusively from the verified JWT payload.

Customers must have `consentStatus: "CONSENTED"`, a recorded consent source, and no opt-out timestamp to be included in a campaign. Campaigns are drafts until explicitly started by an authenticated user. Plivo/Sarvam credentials and public HTTPS/WSS endpoints must be configured before starting calls. Customer import request bodies use `{ "customers": [...] }`.

Audio test batches require an explicit consent confirmation. Numbers are sent to Plivo as entered (the API does not add a country prefix); calls advance one at a time after the preceding call reaches a final provider status. Provider status events and call durations are persisted. Audio test calls play the configured recording and do not record or transcribe customer audio.

Completed conversations persist a transcript, AI summary, typed outcome, and outcome timestamp. Outcome analysis creates a payment commitment when a promise and usable amount/date are extracted, and creates a follow-up for actionable outcomes. Derived records are linked to the originating call and are idempotently created.

Dashboard analytics are tenant-scoped and calculated from persisted call, campaign, commitment, and follow-up records. Call analytics cover the latest 30 days; payment analytics include six-month commitment trends and overdue operations.
