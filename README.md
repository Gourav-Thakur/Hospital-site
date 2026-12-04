# Vision House Hospital Site

This repository contains the public Vision House Eye Hospital website and a private, single-admin clinic management system. The admin system manages patient records, appointments, doctor availability, medicines, settings, and printable prescriptions.

## Technology

- Next.js 14 App Router and React 18
- TypeScript and Tailwind CSS
- Neon-hosted PostgreSQL via `@neondatabase/serverless`
- Drizzle ORM and Drizzle Kit
- `jose` for signed admin sessions and `bcryptjs` for password verification

## Getting started

Use Node.js 18.17 or newer and npm.

```bash
npm ci
cp .env.example .env.local
```

Set the following values in `.env.local`:

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Neon PostgreSQL connection string, including the SSL options from Neon/Vercel |
| `ADMIN_USERNAME` | The single admin login name |
| `ADMIN_PASSWORD_HASH` | Base64-encoded bcrypt hash; generate with the command below |
| `SESSION_SECRET` | Random secret of at least 16 characters for signing session cookies |

Generate a password hash and a session secret:

```bash
npm run hash-password -- "use-a-strong-password"
openssl rand -base64 32
```

Copy the `ADMIN_PASSWORD_HASH` value printed by the first command into `.env.local`. Never commit `.env.local` or share real credentials. For Vercel, configure the same variables in the project's environment-variable settings.

Before using a new or changed database schema, configure `DATABASE_URL` and apply the schema:

```bash
npm run db:push
```

Start the local app:

```bash
npm run dev
```

The public site is at `http://localhost:3000`; the admin login is at `http://localhost:3000/admin/login`.

## Useful commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Run the local development server |
| `npm run build` | Create a production build and run Next.js type checks |
| `npm run start` | Serve the production build |
| `npm run lint` | Run Next.js linting |
| `npm run db:generate` | Generate a Drizzle migration from schema changes |
| `npm run db:push` | Push the current Drizzle schema directly to the configured database |
| `npm run db:studio` | Open Drizzle Studio for the configured database |
| `npm run hash-password -- "password"` | Generate the encoded admin password hash |

There is currently no test script in `package.json`. Run `npm run build` after code changes to check compilation and types. `drizzle.config.ts` loads `.env.local` for Drizzle Kit commands; the deployed app reads environment variables from its hosting environment.

## Project layout

| Path | Responsibility |
| --- | --- |
| `app/page.tsx` | Public hospital homepage |
| `app/admin/` | Admin pages: dashboard, patients, appointments, login, and settings |
| `app/api/` | Route handlers for authentication and admin data operations |
| `components/` | Shared public-site and admin UI components |
| `components/admin/` | Admin forms, tables, dialogs, and timeline UI |
| `db/schema.ts` | Drizzle/PostgreSQL table definitions |
| `db/index.ts` | Neon HTTP client and Drizzle database instance |
| `lib/auth.ts` | Session signing, verification, and cookie settings |
| `lib/require-admin.ts` | Session lookup helper for server code |
| `lib/availability.ts` | Appointment availability calculation |
| `lib/pms-types.ts` | Shared patient, appointment, schedule, and prescription types/helpers |
| `scripts/hash-password.mjs` | Admin password-hash generator |

## Admin access and security

- `middleware.ts` protects all `/admin/*` pages except `/admin/login`, and all `/api/*` routes except the login/logout endpoints.
- API handlers also use `getAdmin()` before accessing admin data.
- Successful login creates an HTTP-only, same-site session cookie that expires after eight hours. Cookies are marked secure in production.
- Login attempts are rate-limited in memory per warm server instance. This is best-effort protection and is not a shared/distributed rate limiter.
- The admin username, password hash, and signing secret are environment configuration; there is no user table or multi-role account system.

## Main admin workflows and API

| Feature | UI | API |
| --- | --- | --- |
| Patient search, create, update, archive | `/admin/patients` and `/admin/patients/[id]` | `/api/patients` and `/api/patients/[id]` |
| Day view, booking, status changes, rescheduling | `/admin/appointments` | `/api/appointments`, `/api/appointments/[id]`, `/api/appointments/availability` |
| Working hours and schedule exceptions | `/admin/settings` | `/api/schedule/working-hours`, `/api/schedule/exceptions` |
| Medicine list and CSV import/export | Settings and prescription editor | `/api/medicines` and its `import`, `export`, and `[id]` routes |
| Prescription authoring and printing | `/admin/patients/[id]/prescription` | `/api/prescriptions` and `/api/prescriptions/[id]` |
| Letterhead settings | `/admin/settings` | `/api/settings/letterhead` |

Prescriptions are stored as structured text/data rather than as generated PDF or image files:

- The `prescription` row stores patient ID, notes, next-review text, and optional JSONB refraction and clinical findings.
- Each medicine and its instructions are stored as a `prescription_item` row. The medicine name is a snapshot, so later medicine-list edits do not change saved prescriptions.
- The patient profile's prescription timeline is paginated and loads full details only when a record is opened. Deleting a prescription also deletes its item rows.
- The editor saves through the prescriptions API before opening the browser print dialog. Printing does not save a PDF.

## Database notes

The schema in `db/schema.ts` includes:

- `patient`: patient profile and archive flag. Patient IDs are rendered as `VH-` plus a zero-padded numeric ID.
- `working_hours` and `schedule_exception`: recurring weekly availability and dated leave/holiday/extra-hours exceptions.
- `appointment`: appointment date, hourly interval, capacity position, status, and patient relation.
- `visit`: visit details and vitals. It exists in the schema, but a prescription created from the current prescription editor is not automatically associated with a visit (`visit_id` remains unset).
- `medicine`, `prescription`, and `prescription_item`: the medicine catalog and saved prescription data.
- `settings`: key/value settings, including the letterhead.
- `appointments` (plural): a legacy table for the original public-site appointment form. It is separate from the admin PMS `appointment` table (singular).

Appointments use fixed one-hour intervals whose capacity is `slots_per_hour` (currently defaults to four). Active appointment positions are protected by a partial unique index; cancelled and no-show appointments do not occupy a position. Availability logic is in `lib/availability.ts`.

Database timestamps use timezone-aware PostgreSQL timestamps where applicable. Appointment dates and interval times are PostgreSQL `date` and `time` values; the application calculates and displays clinic dates in `Asia/Kolkata`.

## Changing the database schema

1. Update `db/schema.ts`.
2. For a tracked migration, run `npm run db:generate`, inspect the generated migration, and commit it.
3. Apply the migration using the database workflow selected by the project. `npm run db:push` is also available for directly synchronizing the schema; use it deliberately, especially against production.
4. Confirm the application builds and that the affected admin workflow works against a non-production database first.

Avoid running schema changes against production without first reviewing the generated changes and confirming the target `DATABASE_URL`.

## Product references

The original product requirements are in [Patient Management System — Spec (1).md](./Patient%20Management%20System%20%E2%80%94%20Spec%20(1).md). Treat the current source code and schema as authoritative when implementation differs from that planning document.
