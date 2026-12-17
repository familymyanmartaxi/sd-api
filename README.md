# SD API (Shwe Dawei)

NestJS + PostgreSQL + Prisma backend for the Shwe Dawei **Driver App** and **User App**.

Technical patterns (auth, validation, uploads, Prisma config) follow the FT API reference. Business logic is independent.

## Stack

- NestJS 11 (ESM)
- PostgreSQL
- Prisma 7.8 (modern `prisma.config.ts`; Prisma 8 client is still pre-release)
- better-auth (`/api/auth`) with Bearer + Expo plugins
- Zod validation pipes
- Local `/uploads` or Vercel Blob for images

## Quick start

```bash
cp .env.example .env
# ensure DATABASE_URL points at your Postgres db (default: localhost:5434/dw)

pnpm install
pnpm exec prisma migrate dev --name init
pnpm db:seed
pnpm dev
```

API default: `http://localhost:3001`

### API docs

- **Swagger UI:** [http://localhost:3001/docs](http://localhost:3001/docs)
- **OpenAPI JSON:** [http://localhost:3001/docs-json](http://localhost:3001/docs-json) (source: `docs/openapi.json`)
- **Postman:** import `postman/sd-api.postman_collection.json`

### Seed accounts

| Role   | Email                   | Password     |
|--------|-------------------------|--------------|
| Driver | driver@shwedawei.local  | Driver@12345 |
| User   | user@shwedawei.local    | User@12345   |

## Auth

**Driver App:** email + password via `POST /driver/login` (existing accounts only).

**User App:** better-auth under `/api/auth` (email/password).

- Public (no login): trip search, seat map, routes
- Requires rider login: create booking, payment slip, my bookings, e-tickets

Mobile apps should send `Authorization: Bearer <session_token>` and optional `expo-origin: sduser://` / `sddriver://`.

Driver signup is disabled (`POST /driver/register`).

## Main endpoints

### Driver

- `POST /driver/login` — `{ email, password }` → `{ token, driver }`
- `POST /driver/validate-login`
- `GET/PATCH /drivers/me`
- `POST /drivers/me/kpay-qr` (multipart `file`)
- `GET /drivers/me/dashboard?date=YYYY-MM-DD`
- `GET/POST /drivers/me/cars`
- `POST /drivers/me/trips`
- `POST /drivers/me/trips/:id/assign-car`
- `PATCH /drivers/me/trips/:id/seats`
- `GET /drivers/me/trips`
- `GET /drivers/me/earnings`
- `POST /drivers/me/bookings/:id/verify-payment`

### User

- `GET/PATCH /users/me`
- `GET /cars` — public car list (`plateNumber`, `driverName`, `carId`) for search picker
- `GET /trips/search?from=&to=&departureDate=`
- `GET /trips/:tripId/seats`
- `POST /bookings`
- `GET /bookings/me?filter=UPCOMING|COMPLETED|CANCELLED|ALL`
- `GET /bookings/:id`
- `POST /bookings/:id/payment-slip` (multipart `file`)
- `GET /tickets/:ticketRef`

### Shared

- `GET /health`
- `GET /routes`

## Booking rules

1. Seats are reserved in a DB transaction (`AVAILABLE` → `RESERVED`).
2. Reservation expires after `SEAT_RESERVATION_MINUTES` (default 15); cron releases seats.
3. Uploading a payment slip sets `AWAITING_VERIFICATION` — does **not** confirm payment.
4. Driver/admin verification marks payment `VERIFIED`, seats `BOOKED`, issues e-tickets, and records driver earnings.
