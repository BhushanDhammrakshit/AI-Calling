# API Documentation

Swagger is available at `/docs` when the API is running.

## Authentication

- `POST /api/auth/register`
- `POST /api/auth/login`
- `POST /api/auth/accept-invitation`
- `POST /api/auth/refresh`
- `POST /api/auth/forgot-password`
- `POST /api/auth/reset-password`

Registration accepts optional `accountType: "BUSINESS" | "DEVELOPER_API"`; omitted values create a business account. The Developer API sign-up flow sets `DEVELOPER_API`, which is restricted to the Developer API workspace and calling API endpoints.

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

## Platform administration

- `GET /api/admin/overview` (Super Admin only; account and user usage totals)
- `GET /api/admin/tenants/:tenantId/calls?type=business|test&page=1` (Super Admin only; paginated call records, 25 per page)

The call detail response includes timestamps, status, duration, and call-specific metadata. Test-call records also include batch metadata and their ordered status events.

## Calling API for integrations

Sign in to the workspace and open **Developer API** to create/revoke keys, upload MP3/WAV audio, and view usage. A newly created key is displayed once; store it securely on your server.

- `GET /api/developer/api-keys`, `POST /api/developer/api-keys`, `POST /api/developer/api-keys/:keyId/revoke`
- `GET /api/developer/audio`, `POST /api/developer/audio` (`multipart/form-data`, field `file`, MP3/WAV up to 25 MB)
- `GET /api/developer/usage`
- `POST /api/v1/call-batches` (API-key bearer authentication; 202 response)
- `GET /api/v1/call-batches/:batchId` (API-key bearer authentication)

Submit a call batch with:

```json
{
  "audioId": "audio asset ID from the Developer API page",
  "phoneNumbers": ["+919876543210"],
  "consentConfirmed": true
}
```

The create response includes a `batchId`, current `status`, and relative `statusUrl`. Poll that URL with the same API key for provider statuses, call duration, timestamps, and event history. The integration currently allows up to 100 numbers per batch and runs calls one at a time for each workspace. The caller ID and Plivo credentials are configured by the service operator. These prerecorded calls do not record or transcribe recipient audio.

New uploaded audio is stored in a private Cloudflare R2 bucket using its S3-compatible API. Set `R2_ACCOUNT_ID`, `R2_BUCKET_NAME`, `R2_ACCESS_KEY_ID`, and `R2_SECRET_ACCESS_KEY` in the API environment; `R2_ENDPOINT` is optional and defaults to the account's R2 endpoint. Use bucket-scoped credentials and keep the bucket private. The database stores object keys and metadata, and the API serves the object through short-lived signed URLs. Existing records with local filesystem paths remain readable only where those original files are available. Plivo must be able to reach `API_PUBLIC_URL` over public HTTPS to fetch signed audio URLs.

Customers must have `consentStatus: "CONSENTED"`, a recorded consent source, and no opt-out timestamp to be included in a campaign. Campaigns are drafts until explicitly started by an authenticated user. Plivo/Sarvam credentials and public HTTPS/WSS endpoints must be configured before starting calls. Customer import request bodies use `{ "customers": [...] }`.

Audio test batches require an explicit consent confirmation. Numbers are sent to Plivo as entered (the API does not add a country prefix); calls advance one at a time after the preceding call reaches a final provider status. Provider status events and call durations are persisted. Audio test calls play the configured recording and do not record or transcribe customer audio.

Completed conversations persist a transcript, AI summary, typed outcome, and outcome timestamp. Outcome analysis creates a payment commitment when a promise and usable amount/date are extracted, and creates a follow-up for actionable outcomes. Derived records are linked to the originating call and are idempotently created.

Dashboard analytics are tenant-scoped and calculated from persisted call, campaign, commitment, and follow-up records. Call analytics cover the latest 30 days; payment analytics include six-month commitment trends and overdue operations.
