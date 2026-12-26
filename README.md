# HMS-Medico

![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?style=flat-square&logo=javascript&logoColor=black)

![Maintenance](https://img.shields.io/badge/Maintained%3F-yes-green.svg?style=flat-square) 
![GitHub stars](https://img.shields.io/github/stars/vikasthakurr/HMS-Medico?style=flat-square) 
![GitHub forks](https://img.shields.io/github/forks/vikasthakurr/HMS-Medico?style=flat-square)

## Overview

Hospital Management System (HMS) web application with doctor scheduling, patient medical records, and appointment tracking.

**Tags:** `#hospital-management` `#javascript` `#healthcare` `#web-application` `#management-system`

## Key Highlights & Concepts

- **Clean Architecture:** Semantic structuring, modular components, and maintainable codebase.
- **Responsive Design:** Fluid UX optimized across mobile, tablet, and desktop viewports.
- **Modern Standards:** Built following the latest web development standards and best practices.

## Getting Started

### Prerequisites
- [Node.js](https://nodejs.org/) (v16+ or v18+ recommended)
- Modern Web Browser (Chrome, Firefox, Safari)
- Git installed on your system

### Installation

```bash
git clone https://github.com/vikasthakurr/HMS-Medico.git
cd HMS-Medico
npm install
cp .env.example .env   # then edit the values
```

### Local database (macOS)

The default `MONGODB_URI` uses a local MongoDB instance at `127.0.0.1:27017`
with a single `hms` database. This workspace has a checksum-verified MongoDB
8.0.38 installation under the ignored `.local/mongodb` directory. Start the
database automatically whenever you run `npm start` or `npm run dev` (you can
also run `npm run db:start` yourself).

The database runs in the background, independently of the app, and stores data
persistently under `.local/mongo-data`. Logs are in `.local/mongo.log`. The
workspace's **Service status** page shows whether the database is connected.

The MongoDB binary and data are intentionally excluded from Git. For a fresh
checkout, install MongoDB using the [official macOS instructions](https://www.mongodb.com/docs/v8.0/tutorial/install-mongodb-on-os-x/)
and either start that installation normally or supply its executable with
`MONGOD_BINARY=/absolute/path/to/mongod npm run db:start`.

## Architecture

HMS Medico is a **modular monolith**: one Node.js (Express) application, one
`package.json`, one process and one MongoDB database. Each feature lives in its
own module under `src/modules/` with its own routes, controllers, models and
validators. Shared middleware and helpers live in `src/common/`.

## Environment Variables

Copy `.env.example` to `.env` in the repository root.

| Variable      | Description                                                              |
| ------------- | ------------------------------------------------------------------------ |
| `PORT`        | Port the app runs on (default `3000`)                                    |
| `NODE_ENV`    | `development` or `production`                                            |
| `MONGODB_URI` | MongoDB connection string (local, or Atlas). Include a database name, e.g. `.../hms?...` |
| `JWT_SECRET`  | Secret for signing/verifying JWTs                                        |
| `LAB_MODE`    | `true` skips login and gives everyone administrator access (see below)   |
| `SEED_DEMO`   | `true` loads the demo data on startup if the database is empty           |

> Never commit real secrets. `.env` files are gitignored.

## Running the Project

```bash
npm install                # first time only
cp .env.example .env       # first time only, then edit the values
npm start
```

`npm start` does everything: it starts the local MongoDB if `MONGODB_URI` points
at this machine (it does nothing for an Atlas URI), connects, loads the demo data
when `SEED_DEMO=true` and the database is empty, and starts the server. Express
serves both the API and the frontend, so open `http://localhost:3000`.

```bash
npm run dev     # same, with auto-restart on file changes
npm test        # tests
```

`GET /health` reports that the app is up.

### Browser workspace

Open `http://localhost:3000/` to use the Medico frontend. Express serves the
`public/` folder; there is no separate frontend server or build step.

For shared workspace access, set `LAB_MODE=true` in `.env` (also shown in the
example). The workspace automatically opens with shared administrator access:
no login, registration, or auth database account is needed. The app attaches a
signed administrator identity to every API request. Every visitor has the same
access, so do not use real patient data and do not expose it publicly.

Set `LAB_MODE=false` and restart to restore ordinary authentication. In that
mode, the homepage opens to a visitor dashboard, and you sign in to access live
records. Use the sidebar for patients, the care team, appointments, medical
records, laboratory, pharmacy, billing, and notifications. The laboratory
includes a test catalog, and pharmacy includes dispensing. Available buttons
follow the signed-in account's role. Records open in a detail dialog with the
corresponding actions, such as adding prescriptions, entering results,
restocking medications, and recording payments.

Patient names open a chart with contact information, allergies, emergency
contacts, insurance, visit history, lab results, dispensed medications, and
invoices. Related sections link directly to filtered workspace views. Booking
and visit-record forms can start from the chart with the patient already selected.
Searchable patient, doctor, medication, and test selectors keep record IDs out of
the selection flow. The header search opens the patient directory with a search
filter. The frontend remains buildless; `public/workspace.js` provides these
record-selection and chart components.

The overview includes today's scheduled visits, pending laboratory work, and
outstanding invoices. Patient charts offer role-appropriate shortcuts for test
orders, prescribing against a selected visit, invoicing, and dispensing. Forms
show field-level validation and ask before discarding unsaved edits.

The frontend calls `/api` on the same origin. Ordinary signed-in sessions are
kept in browser session storage and can refresh using the auth module. Hash
navigation allows reloading any workspace view without additional server routes.

The sidebar's **Service status** page lists all nine modules and shows them as
online when the database is connected. Admin/analytics remains unimplemented.
The frontend tests compare the available workflows with all 51 routes across the
eight business modules.

### Demo data

The repository includes hardcoded demo data: 8 patients, 7 staff (doctors, a
nurse, a lab technician and a pharmacist), 14 appointments, 8 medical records,
8 lab tests and 6 lab orders, 11 medications (two below reorder level),
2 dispenses, 7 invoices (paid, partial, unpaid and cancelled) and 5 notifications.
Appointment dates are relative to today, so there are always past, current and
upcoming visits. The data lives in `src/seed/demoData.js`.

```bash
npm run seed               # add any missing demo records (safe to re-run)
npm run seed -- --remove   # delete only the demo records
npm run seed -- --reset --confirm=DATABASE_NAME  # restore the fixed demo records
```

Every demo record has a fixed ID, so seeding never creates duplicates and never
overwrites records you have edited. Set `SEED_DEMO=true` to load the data
automatically on startup when the database is empty. This is useful on Vercel,
where you can't run a script against the deployed database. Demo user accounts
are not created. Use `LAB_MODE=true`, or register an account.

The reset command replaces only the fixed demo IDs, including their edited or
deleted fields, and recreates missing demo records. It retains all user-created
records and accounts. Replace `DATABASE_NAME` with the database name from your
connection string. Run this command from your terminal; there is no reset API or
frontend control. Restoring the baseline is a series of per-collection writes;
if interrupted, rerun the same command to finish. It does not clear an entire
database or remove records created during a session.

### Operational checks

`/health` checks that the HTTP server responds. `/ready` returns HTTP 200 only
when the database is connected, otherwise HTTP 503. On Vercel, the readiness
check establishes the lazy database connection. Both can be used by deployment
monitoring. Responses include an `X-Request-ID` header for tracing a request in
server logs; validation errors also include field paths for inline feedback.
Indexes cover active patient lists, appointments by date and patient, clinical
history, patient invoices, and laboratory queues. MongoDB creates these declared
indexes on connection using the existing Mongoose configuration.

### Deploying to Vercel

Vercel's Express support runs `src/app.js` as a single serverless function and
serves everything in `public/` as static files (`vercel.json` only sets
`"framework": "express"`). The app connects to the database on the first request.

1. Create a MongoDB Atlas cluster and allow network access from anywhere (`0.0.0.0/0`).
2. Import the repository in Vercel. Leave **Root Directory** empty (the repo root), and leave **Output Directory**, **Build Command** and **Install Command** at their defaults.
3. Set the environment variables `MONGODB_URI` (with a database name, e.g. `.../hms?...`), `JWT_SECRET` and `LAB_MODE`. Add `SEED_DEMO=true` to start with demo data.
4. Deploy.

## API Reference

All requests go to the app at `http://localhost:3000`. Protected routes require an `Authorization: Bearer <token>` header.

### Auth (`/api/auth`)

| Method | Endpoint           | Auth   | Description               |
| ------ | ------------------ | ------ | ------------------------- |
| POST   | `/register`        | Public | Register a user           |
| POST   | `/login`           | Public | Login, returns tokens     |
| POST   | `/refresh-token`   | Public | Get a new access token    |
| POST   | `/forgot-password` | Public | Request password reset    |
| POST   | `/reset-password`  | Public | Reset password with token |
| GET    | `/profile`         | Yes    | Current user profile      |
| POST   | `/logout`          | Yes    | Invalidate refresh token  |
| POST   | `/change-password` | Yes    | Change password           |

### Patients (`/api/patients`)

| Method | Endpoint | Auth                        | Description    |
| ------ | -------- | --------------------------- | -------------- |
| POST   | `/`      | admin, receptionist, doctor | Create patient |
| GET    | `/`      | Any logged-in               | List / search  |
| GET    | `/:id`   | Any logged-in               | Get one        |
| PUT    | `/:id`   | admin, receptionist, doctor | Update         |
| DELETE | `/:id`   | admin                       | Soft delete    |

### Doctors (`/api/doctors`)

| Method | Endpoint            | Auth          | Description         |
| ------ | ------------------- | ------------- | ------------------- |
| POST   | `/`                 | admin         | Create doctor/staff |
| GET    | `/`                 | Any logged-in | List / filter       |
| GET    | `/:id`              | Any logged-in | Get one             |
| PUT    | `/:id`              | admin         | Update              |
| PUT    | `/:id/availability` | admin, doctor | Update schedule     |
| DELETE | `/:id`              | admin         | Soft delete         |

### Appointments (`/api/appointments`)

| Method | Endpoint          | Auth                        | Description                      |
| ------ | ----------------- | --------------------------- | -------------------------------- |
| POST   | `/`               | Any logged-in               | Book or join the waiting queue   |
| GET    | `/`               | Any logged-in               | List / filter, including `?status=waiting` |
| GET    | `/:id`            | Any logged-in               | Get one                          |
| PUT    | `/:id/reschedule` | Any logged-in               | Move a scheduled visit and release the old slot |
| PUT    | `/:id/cancel`     | Any logged-in               | Cancel a visit or leave the queue |
| PUT    | `/:id/status`     | admin, doctor, receptionist | Mark completed/no_show           |

Check `data.appointment.status` after booking. Both outcomes return HTTP `201`.

- `scheduled` confirms a visit. Only scheduled visits count toward the dashboard schedule.
- `waiting` records a request for an occupied interval. The response includes a server-assigned
  `queuedAt` and a one-based `queuePosition` for the exact doctor, day, start and end.
  Refresh the list or detail to see the current position.

An active duplicate for the same patient and exact slot returns `409`. A conflicting
reschedule also returns `409` and preserves the original visit. Cancelling or moving a
scheduled visit promotes the earliest eligible waiting requests in place, preserving
their IDs. The full requested interval must be free. Touching endpoints still conflict.
Elapsed start times are skipped. Staff cannot manually change a waiting request's status.

See the [queue implementation and operations guide](docs/appointment-waiting-queue.md#operating-the-queue)
for index checks, recovery, testing and rollback.

### EMR (`/api/emr`)

| Method | Endpoint              | Auth          | Description         |
| ------ | --------------------- | ------------- | ------------------- |
| POST   | `/`                   | admin, doctor | Create visit record |
| GET    | `/`                   | Any logged-in | List / filter       |
| GET    | `/patient/:patientId` | Any logged-in | Patient history     |
| GET    | `/:id`                | Any logged-in | Get one             |
| PUT    | `/:id`                | admin, doctor | Update              |
| POST   | `/:id/prescriptions`  | admin, doctor | Add prescription    |
| POST   | `/:id/lab-orders`     | admin, doctor | Add lab order       |

### Lab (`/api/lab`)

| Method | Endpoint              | Auth                          | Description           |
| ------ | --------------------- | ----------------------------- | --------------------- |
| POST   | `/tests`              | admin                         | Add test to catalog   |
| GET    | `/tests`              | Any logged-in                 | List catalog          |
| PUT    | `/tests/:id`          | admin                         | Update test           |
| POST   | `/orders`             | admin, doctor                 | Create lab order      |
| GET    | `/orders`             | Any logged-in                 | List orders           |
| GET    | `/orders/:id`         | Any logged-in                 | Get one               |
| PUT    | `/orders/:id/collect` | admin, lab_technician         | Mark sample collected |
| PUT    | `/orders/:id/result`  | admin, lab_technician         | Enter result          |
| PUT    | `/orders/:id/cancel`  | admin, doctor, lab_technician | Cancel order          |

### Pharmacy (`/api/pharmacy`)

| Method | Endpoint               | Auth              | Description     |
| ------ | ---------------------- | ----------------- | --------------- |
| POST   | `/drugs`               | admin, pharmacist | Add drug        |
| GET    | `/drugs`               | Any logged-in     | List / search   |
| GET    | `/drugs/low-stock`     | admin, pharmacist | Low-stock drugs |
| GET    | `/drugs/:id`           | Any logged-in     | Get one         |
| PUT    | `/drugs/:id`           | admin, pharmacist | Update          |
| PUT    | `/drugs/:id/add-stock` | admin, pharmacist | Restock         |
| POST   | `/dispense`            | admin, pharmacist | Dispense drugs  |
| GET    | `/dispense`            | Any logged-in     | List dispenses  |

### Billing (`/api/billing`)

| Method | Endpoint        | Auth                | Description                        |
| ------ | --------------- | ------------------- | ---------------------------------- |
| POST   | `/`             | admin, receptionist | Create invoice                     |
| GET    | `/`             | Any logged-in       | List / filter by patient or status |
| GET    | `/:id`          | Any logged-in       | Get one                            |
| POST   | `/:id/payments` | admin, receptionist | Record a payment                   |
| PUT    | `/:id/cancel`   | admin, receptionist | Cancel invoice                     |

### Notifications (`/api/notifications`)

| Method | Endpoint     | Auth                                        | Description                              |
| ------ | ------------ | ------------------------------------------- | ---------------------------------------- |
| POST   | `/`          | admin, doctor, receptionist, lab_technician | Send a notification (email/SMS)          |
| GET    | `/`          | Any logged-in (staff see all, others only their own) | List / filter by recipient, type, status. `limit` is capped at 100 |
| GET    | `/:id`       | Any logged-in (own only, unless staff)      | Get one                                  |
| PUT    | `/:id/read`  | Any logged-in (own only, unless staff)      | Mark as read                             |
| PUT    | `/:id/retry` | admin, receptionist                         | Retry a failed notification              |

> Staff means admin, doctor, receptionist and lab technician. The recipient must be an email address for `email` and a phone number for `sms`.
>
> The notifications module simulates sending by logging to the console. Swap in a real email/SMS provider (nodemailer, SendGrid, Twilio) in `src/modules/notifications/utils/sender.js`.

### Example: register and log in

```bash
# register
curl -X POST http://localhost:3000/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{"firstName":"Jane","lastName":"Doe","email":"jane@example.com","password":"secret123","role":"admin"}'

# login (returns accessToken)
curl -X POST http://localhost:3000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"jane@example.com","password":"secret123"}'

# use the token on a protected route
curl http://localhost:3000/api/auth/profile \
  -H "Authorization: Bearer <accessToken>"
```

## Repository Structure

```text
HMS-Medico/
 public/                  Browser frontend (served by Express)
 scripts/                 Local database helper
 src/
   seed/demoData.js       Hardcoded demo data
   app.js                 Express app: middleware and module routes
   server.js              Connects to MongoDB and starts the server
   config/db.js           MongoDB connection
   common/                Shared middleware, errors, helpers
   modules/
     auth/  patients/  doctors/  appointments/  emr/
     lab/   pharmacy/  billing/  notifications/
       (each: routes/ controllers/ models/ validators/)
 test/                    Frontend and app tests
 .env.example             Environment variables
 vercel.json              Vercel configuration (framework: express)
```

---

## Author

**Vikas Thakur**  
- **LinkedIn:** [@vikasthakurr](https://www.linkedin.com/in/vikasthakurr)  
- **Twitter / X:** [@vikasthaakurr](https://twitter.com/vikasthaakurr)  
- **GitHub:** [@vikasthakurr](https://github.com/vikasthakurr)
