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

1. **Clone the repository:**
   ```bash
   git clone https://github.com/vikasthakurr/HMS-Medico.git
   cd HMS-Medico
   ```
2. **Install dependencies:**
   ```bash
   npm install
   ```
3. **Run the development server / application:**
   ```bash
   npm run dev # or npm start
   ```

# install dependencies for all services
npm run install:all
```

### Local database (macOS)

The service `.env.example` files use a local MongoDB instance at
`127.0.0.1:27017`, with a separate `hms_*` database for each service.
This workspace has a checksum-verified MongoDB 8.0.38 installation under the
ignored `.local/mongodb` directory. Start the database and application with:

```bash
npm run db:start
npm start
```

The database runs in the background, independently of `npm start`, and stores
data persistently under `.local/mongo-data`. Logs are in `.local/mongo.log`.
After restarting the computer, run `npm run db:start` again. Check the workspace's
**Service status** page; all nine services should be online before using records.

The MongoDB binary and data are intentionally excluded from Git. For a fresh
checkout, install MongoDB using the [official macOS instructions](https://www.mongodb.com/docs/v8.0/tutorial/install-mongodb-on-os-x/)
and either start that installation normally or supply its executable with
`MONGOD_BINARY=/absolute/path/to/mongod npm run db:start`.

## Environment Variables

Every service has a `.env.example` file. Copy it to `.env` in each service folder and fill in your values.

```bash
# example for one service
cp services/auth-service/.env.example services/auth-service/.env
```

To copy every service's example at once (from the repo root):

```bash
for d in gateway services/*/; do
  [ -f "$d/.env.example" ] && cp -n "$d/.env.example" "$d/.env"
done
```

Common variables:

| Variable      | Description                                           |
| ------------- | ----------------------------------------------------- |
| `PORT`        | Port the service runs on                              |
| `NODE_ENV`    | `development` or `production`                         |
| `MONGODB_URI` | MongoDB connection string for that service's database |
| `JWT_SECRET`  | Secret for signing/verifying JWTs                     |

> **Important:** `JWT_SECRET` must be **identical** across the gateway and all services, otherwise tokens issued by the auth service won't verify at the gateway. Never commit real secrets — `.env` files are gitignored.

## Running the Project

Make sure MongoDB is reachable and every service has its `.env` set up.

```bash
# run all services together (with hot reload)
npm run dev

# or run in production mode
npm start

# run a single service
npm run dev:auth
npm run dev:patient
# ...etc
```

Once running, the gateway is at `http://localhost:3000`. Every service also exposes a `/health` endpoint.

### Browser workspace

Open `http://localhost:3000/` to use the Medico frontend. The gateway serves
`gateway/public` using Express static middleware; there is no separate frontend
server, build step, or frontend dependency installation.

For shared workspace access, set `LAB_MODE=true` in `gateway/.env` (also shown in
the example). The workspace automatically opens with shared administrator access:
no login, registration, or auth database account is needed. The gateway supplies
a signed identity to downstream services. Every visitor has the same access.

Set `LAB_MODE=false` and restart the gateway to restore ordinary authentication.
In that mode, the homepage opens to a visitor dashboard, and you sign in to access
live records. Use the sidebar for patients, the care team,
appointments, medical records, laboratory, pharmacy, billing, and notifications.
The laboratory includes a test catalog, and pharmacy includes dispensing.
Available buttons follow the signed-in account's role. Records open in a detail
dialog with the corresponding actions, such as adding prescriptions, entering
results, restocking medications, and recording payments.

The frontend calls `/api` on the same origin. Ordinary signed-in sessions are kept in browser
session storage and can refresh using the existing auth service. Hash navigation
allows reloading any workspace view without additional server routes.

The gateway can serve the workspace even when a data service is unavailable.
Using live records still requires all relevant services to connect to
MongoDB. If startup reports `querySrv ENOTFOUND`, correct the `MONGODB_URI`
hostname in each affected service's `.env`, then restart the stack.

Run the frontend and gateway checks with `npm test --prefix gateway`.

The sidebar's **Service status** page checks the `/health` endpoint of all nine
implemented services through the gateway. It reports HTTP availability and can
be refreshed without opening individual service ports. Admin/analytics remains
unimplemented. The frontend checks compare its available workflows with all 51
routes across the eight business services. Authentication workflows remain
available in normal mode; shared workspace mode uses automatic administrator access.

## API Reference

All requests go through the gateway at `http://localhost:3000`. Protected routes require an `Authorization: Bearer <token>` header.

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
| POST   | `/`               | Any logged-in               | Book (rejects overlapping slots) |
| GET    | `/`               | Any logged-in               | List / filter                    |
| GET    | `/:id`            | Any logged-in               | Get one                          |
| PUT    | `/:id/reschedule` | Any logged-in               | Reschedule                       |
| PUT    | `/:id/cancel`     | Any logged-in               | Cancel                           |
| PUT    | `/:id/status`     | admin, doctor, receptionist | Mark completed/no_show           |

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
| GET    | `/`          | Any logged-in                               | List / filter by recipient, type, status |
| GET    | `/:id`       | Any logged-in                               | Get one                                  |
| PUT    | `/:id/read`  | Any logged-in                               | Mark as read                             |
| PUT    | `/:id/retry` | admin, receptionist                         | Retry a failed notification              |

> The notification service simulates sending by logging to the console. Swap in a real email/SMS provider (nodemailer, SendGrid, Twilio) in `src/utils/sender.js`.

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
 .editorconfig
 .github
 .gitignore
 CODE_OF_CONDUCT.md
 CONTRIBUTING.md
 LICENSE
 README.md
 gateway
 package-lock.json
 package.json
 ... (2 more items)
```

---

## Author

**Vikas Thakur**  
- **LinkedIn:** [@vikasthakurr](https://www.linkedin.com/in/vikasthakurr)  
- **Twitter / X:** [@vikasthaakurr](https://twitter.com/vikasthaakurr)  
- **GitHub:** [@vikasthakurr](https://github.com/vikasthakurr)
