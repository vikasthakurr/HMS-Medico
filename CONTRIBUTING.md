# Contributing to HMS Medico

Thanks for your interest in contributing! This guide covers how to get set up and the conventions we follow.

## Getting Started

1. Fork the repository and clone your fork.
2. Install dependencies:
   ```bash
   npm install
   ```
3. Copy `.env.example` to `.env` and fill in your values (see the [README](README.md#environment-variables)).
4. Make sure MongoDB is reachable, then start the app:
   ```bash
   npm run dev
   ```

## Project Conventions

- **Language:** JavaScript with ES Modules (`import`/`export`). Use `.js` extensions in relative imports.
- **Style:** Keep it simple and readable. Business logic lives in controllers, Mongoose schemas in models, Express routing in routes.
- **Shared code:** Common middleware, error handling, and utilities go in `src/common/`.
- **Errors:** Throw `AppError(message, statusCode)` from `src/common` and let the central error handler format the response.
- **Auth:** Protect routes with `verifyToken` and restrict by role with `authorize(...roles)`.
- **New feature?** Add a module under `src/modules/<name>/` with `models/`, `controllers/`, `routes/` and `validators/`, then mount its routes in `src/app.js`.

## Making Changes

1. Create a branch off `main`:
   ```bash
   git checkout -b feature/short-description
   ```
2. Make your changes. Test the affected module's endpoints (the README has curl examples).
3. Keep commits focused and write clear commit messages. Prefix with the area of change (e.g. `docs:`, `auth:`, `billing:`) so history is easy to scan.
4. Push your branch and open a Pull Request against `main`.

When you pair on a change, credit the other person with a co-author trailer in the commit body:

```
Co-authored-by: Name <email@example.com>
```

## Pull Request Checklist

- [ ] The app starts without errors (`npm run dev`) and `npm test` passes.
- [ ] No secrets or `.env` files are committed.
- [ ] New endpoints are documented in the README.
- [ ] The change is scoped to one concern.

## Reporting Issues

Open an issue describing:

- What you expected to happen
- What actually happened
- Steps to reproduce
- Which module is involved

## Code of Conduct

By participating, you agree to abide by our [Code of Conduct](CODE_OF_CONDUCT.md).
