# AppointFlow — Booking & Appointment System

A full-stack, multi-role online booking and appointment scheduling platform built with **React**, **TypeScript**, **Node.js / Express**, **PostgreSQL**, **Prisma**, and **BullMQ / node-cron**.

Designed for service providers such as clinics, salons, tutors, and consultants, AppointFlow handles timezone-aware slot generation, temporary slot holds, double-booking prevention under concurrent requests, booking lifecycle state transitions, email notifications, and calendar exports.

---

## Features

### Roles & Authentication
- Three roles: **Customer**, **Provider**, and **Admin**
- Password hashing with `bcryptjs` and JWT-based authentication
- Forgot password / reset password flow via email
- Personal profile updates (name, avatar URL, and timezone preference)
- Admin approval workflow required before providers appear in the public directory

### Provider Profile, Services & Availability
- Provider profiles with business name, category, bio, location, and photo
- Full CRUD for services with name, description, duration (minutes), buffer time, and price (PKR)
- Server-enforced ownership so providers can only manage their own profile, services, and availability
- Weekly recurring schedule supporting multiple time ranges per day (e.g., `09:00–13:00` and `14:00–18:00`) and breaks
- One-time date exceptions and holidays
- Configurable minimum booking notice, maximum advance window, and cancellation cutoff hours
- Server-side validation rejecting overlapping or invalid time ranges

### Slot Generation & Booking Engine
- Server-side slot computation accounting for duration, buffer time, breaks, holidays, existing bookings, and active holds
- All timestamps stored in **UTC** and displayed in the user's selected local timezone (with DST handling via **Luxon**)
- Day and week calendar views with Morning/Afternoon grouping and disabled unavailable slots
- **Temporary slot holds** (default 5 minutes) with automatic background expiry
- **Double-booking prevention** using PostgreSQL row-level locking (`SELECT ... FOR UPDATE`) inside transactions plus a `btree_gist` exclusion constraint
- **Booking lifecycle state machine**: `PENDING`, `CONFIRMED`, `CANCELLED`, `COMPLETED`, `NO_SHOW`
- Complete transition audit log (`BookingAuditLog`) recording actor, role, timestamp, and reason
- **Atomic rescheduling**: the customer never loses their existing slot unless the new slot is locked and secured in the same transaction

### Notifications, Calendar & Dashboards
- Email notifications for booking confirmation, cancellation, and reschedule (with JSON console preview fallback when SMTP is not configured)
- Automatic **24-hour** and **1-hour** appointment reminders with idempotency via `NotificationLog`
- Background job scheduler using **BullMQ (Redis)** with automatic **`node-cron`** fallback
- Downloadable **`.ics`** calendar file and **"Add to Google Calendar"** link for every booking
- **Customer Dashboard (`My Bookings`)**: upcoming/past appointments, cancel, atomic reschedule, `.ics` export
- **Provider Dashboard**: appointments list, today's count, weekly bookings, cancellation rate, services CRUD, availability & exceptions manager, and booking policies
- **Admin Dashboard**: platform statistics, user list, provider approval/revocation, and all platform bookings

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 18, TypeScript, Vite, Tailwind CSS, React Router, Axios, Luxon, Lucide Icons |
| **Backend** | Node.js, Express, TypeScript, Zod, JWT, bcryptjs, Luxon, Helmet, CORS |
| **Database** | PostgreSQL 16 (Prisma ORM) — with automatic embedded PGlite fallback in local dev |
| **Jobs & Cache** | BullMQ + Redis 7 (automatic `node-cron` fallback when Redis is unavailable) |
| **Email & Calendar** | Nodemailer, `ical-generator`, Google Calendar deep links |
| **API Docs** | Swagger UI (`swagger-jsdoc` + `swagger-ui-express`) at `/api/docs` |
| **Testing** | Vitest, PGlite (PostgreSQL concurrency integration test) |
| **DevOps** | Docker, Docker Compose, Nginx |

---

## Project Structure

```text
Booking & Appointment System/
├── client/                     # React + Vite frontend
│   ├── src/
│   │   ├── components/         # Navbar, StatusBadge
│   │   ├── context/            # AuthContext
│   │   ├── data/               # Common timezones & helpers
│   │   ├── pages/              # Directory, ProviderProfile, MyBookings, Dashboards, Auth
│   │   ├── services/           # Axios API client & types
│   │   ├── App.tsx
│   │   └── main.tsx
│   ├── Dockerfile
│   └── nginx.conf
├── server/                     # Express + Prisma backend
│   ├── prisma/
│   │   └── schema.prisma       # Relational schema & enums
│   ├── src/
│   │   ├── config/             # env, db, embeddedDb, swagger
│   │   ├── data/               # seed.ts (auto-seeds empty DB on startup)
│   │   ├── middleware/         # auth (JWT + RBAC), errorHandler
│   │   ├── routes/             # auth, providers, bookings, admin
│   │   ├── services/           # slotService, bookingService, emailService, calendarService, jobService
│   │   ├── app.ts
│   │   └── index.ts
│   ├── tests/                  # Unit & 20-request concurrency tests
│   ├── .env.example
│   └── Dockerfile
├── dev.mjs                     # Starts server & client together
├── docker-compose.yml          # PostgreSQL + Redis + Server + Client
└── package.json
```

---

## Database ER Diagram

```mermaid
erDiagram
    User ||--o| ProviderProfile : "has (if PROVIDER)"
    User ||--o{ Booking : "places (as CUSTOMER)"
    User ||--o{ SlotHold : "holds"
    User ||--o{ BookingAuditLog : "performs"
    ProviderProfile ||--o{ Service : "offers"
    ProviderProfile ||--o{ AvailabilityRule : "defines"
    ProviderProfile ||--o{ AvailabilityException : "has"
    ProviderProfile ||--o{ Booking : "receives"
    ProviderProfile ||--o{ SlotHold : "has"
    Service ||--o{ Booking : "booked for"
    Service ||--o{ SlotHold : "held for"
    Booking ||--o{ BookingAuditLog : "logs transitions"
```

---

## Getting Started (Local Development)

### Prerequisites
- **Node.js** v20+ (tested with v24)
- **PostgreSQL 16** (optional locally — in development mode, the server automatically starts an embedded persisted `PGlite` PostgreSQL server on `127.0.0.1:5432` if none is running)

### 1. Install Dependencies
```bash
npm --prefix server install
npm --prefix client install
```

### 2. Configure Environment
Copy `server/.env.example` to `server/.env` and update values as needed:
```env
PORT=5000
NODE_ENV=development
DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/booking_db?schema=public&connection_limit=1
JWT_SECRET=your-secret-key
JWT_EXPIRES_IN=7d
CLIENT_URL=http://localhost:5173
HOLD_DURATION_MINUTES=5
```

> **Note:** Remove `&connection_limit=1` when connecting to a standard external PostgreSQL or Docker database.

### 3. Run Both Frontend & Backend
From the project root:
```bash
npm run dev
```

Or run them separately:
```bash
# Terminal 1 (Backend on http://localhost:5000)
cd server
npm run dev

# Terminal 2 (Frontend on http://localhost:5173)
cd client
npm run dev
```

On first boot against an empty database, the server automatically initializes the schema (in embedded dev mode) and runs `seedIfEmpty()`.

### Useful URLs
- **Frontend:** `http://localhost:5173`
- **Backend API:** `http://localhost:5000/api`
- **Health Check:** `http://localhost:5000/api/health`
- **Swagger API Docs:** `http://localhost:5000/api/docs`

---

## Running with Docker Compose

```bash
docker compose up --build -d
docker compose exec server npx prisma db push
docker compose exec server npm run db:seed
```

- **Frontend (Nginx):** `http://localhost:3000`
- **Backend API & Swagger:** `http://localhost:5000/api/docs`
- **PostgreSQL:** `localhost:5432`
- **Redis:** `localhost:6379`

---

## API Overview

| Method | Endpoint | Access | Description |
| --- | --- | --- | --- |
| `POST` | `/api/auth/register` | Public | Register a Customer or Provider account |
| `POST` | `/api/auth/login` | Public | Authenticate and receive a JWT token |
| `POST` | `/api/auth/forgot-password` | Public | Request a password reset email link |
| `POST` | `/api/auth/reset-password` | Public | Reset password with a valid token |
| `GET` / `PATCH` | `/api/auth/me` | Authenticated | View or update profile & timezone |
| `GET` | `/api/providers` | Public | List approved providers (search & category filters) |
| `GET` | `/api/providers/:id` | Public | Get approved provider profile & active services |
| `GET` | `/api/providers/:id/slots` | Public | Compute available slots for service & date range |
| `GET` / `PUT` | `/api/providers/me/profile` | Provider | View/update provider profile & policies |
| `POST` / `PUT` / `DELETE` | `/api/providers/me/services/:serviceId?` | Provider | Manage provider services |
| `GET` / `PUT` | `/api/providers/me/availability/rules` | Provider | Manage weekly recurring schedule |
| `POST` / `DELETE` | `/api/providers/me/availability/exceptions/:id?` | Provider | Manage holidays & date exceptions |
| `GET` | `/api/providers/me/dashboard` | Provider | Appointments list, today's count & stats |
| `POST` / `DELETE` | `/api/bookings/holds/:holdId?` | Customer | Place or release a temporary slot hold |
| `POST` | `/api/bookings` | Customer | Confirm a booking (concurrency-safe) |
| `GET` | `/api/bookings/my` | Customer | List current customer's bookings |
| `GET` | `/api/bookings/:id` | Owner / Admin | Get booking details & audit log |
| `PATCH` | `/api/bookings/:id/status` | Owner / Admin | Confirm, cancel, complete, or mark no-show |
| `POST` | `/api/bookings/:id/reschedule` | Owner / Admin | Atomically reschedule to a new slot |
| `GET` | `/api/bookings/:id/ics` | Owner / Admin | Download RFC 5545 `.ics` calendar file |
| `GET` | `/api/bookings/:id/google-calendar` | Owner / Admin | Get "Add to Google Calendar" URL |
| `GET` | `/api/admin/stats` | Admin | Platform-wide statistics |
| `GET` | `/api/admin/users` | Admin | List all users & provider status |
| `PATCH` | `/api/admin/providers/:providerId/approve` | Admin | Approve or revoke a provider |
| `GET` | `/api/admin/bookings` | Admin | View all platform bookings |

---

## Testing & Verification

Run the unit and concurrency integration tests:
```bash
npm --prefix server test
```

Included test suites:
- **`tests/slotService.test.ts`** — Overlap & invalid range rejection, buffers/breaks/existing bookings, holidays & custom exceptions, and Daylight Saving Time (DST) transition handling.
- **`tests/bookingStateMachine.test.ts`** — Valid and invalid state transitions, role enforcement, and cancellation/reschedule cutoff window.
- **`tests/concurrency.test.ts`** — Sends **20 parallel transactional booking requests** against PostgreSQL (`PGlite`) for the exact same time slot and verifies **exactly 1 succeeds** and **19 fail** with `SLOT_CONFLICT`.

Build & lint commands:
```bash
npm --prefix server run build
npm --prefix server run lint
npm --prefix client run build
npm --prefix client run lint
```

---

## License

Built for educational and internship project submission purposes.
