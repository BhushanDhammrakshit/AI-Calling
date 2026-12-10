# API Documentation

Swagger is available at `/docs` when the API is running.

## Authentication

- `POST /api/auth/register`
- `POST /api/auth/login`
- `POST /api/auth/refresh`
- `POST /api/auth/forgot-password`
- `POST /api/auth/reset-password`

## Customers

- `GET /api/customers`
- `GET /api/customers/:id`
- `POST /api/customers`
- `PUT /api/customers/:id`
- `DELETE /api/customers/:id`

## Dashboard

- `GET /api/dashboard/summary`
- `GET /api/dashboard/call-analytics`
- `GET /api/dashboard/payment-analytics`

All protected routes require `Authorization: Bearer <access-token>`. The tenant is derived exclusively from the verified JWT payload.
