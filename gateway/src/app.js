import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import rateLimit from 'express-rate-limit';
import { createProxyMiddleware } from 'http-proxy-middleware';
import jwt from 'jsonwebtoken';
import { fileURLToPath } from 'node:url';

const app = express();
const labMode = process.env.LAB_MODE === 'true';
const labUser = {
  _id: '000000000000000000000001',
  firstName: 'Student',
  lastName: 'Workspace',
  email: 'student@example.invalid',
  role: 'admin'
};

app.use(helmet());
app.use(cors());
app.use(morgan('dev'));

// Serve the browser app from the gateway, independent of the working directory.
// Static assets do not consume the API rate limit; /api remains protected below.
app.use(express.static(fileURLToPath(new URL('../public/', import.meta.url))));

// rate limiting
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  message: { status: 'error', message: 'Too many requests, slow down' }
});
app.use(limiter);

// service urls
const services = {
  auth: process.env.AUTH_SERVICE_URL || 'http://localhost:3001',
  patient: process.env.PATIENT_SERVICE_URL || 'http://localhost:3002',
  doctor: process.env.DOCTOR_SERVICE_URL || 'http://localhost:3003',
  appointment: process.env.APPOINTMENT_SERVICE_URL || 'http://localhost:3004',
  emr: process.env.EMR_SERVICE_URL || 'http://localhost:3005',
  lab: process.env.LAB_SERVICE_URL || 'http://localhost:3006',
  pharmacy: process.env.PHARMACY_SERVICE_URL || 'http://localhost:3007',
  billing: process.env.BILLING_SERVICE_URL || 'http://localhost:3008',
  notification: process.env.NOTIFICATION_SERVICE_URL || 'http://localhost:3009',
  admin: process.env.ADMIN_SERVICE_URL || 'http://localhost:3010'
};

// routes that dont need login
const publicRoutes = [
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/forgot-password',
  '/api/auth/reset-password',
  '/api/auth/refresh-token'
];

// health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'api-gateway' });
});

// Explicit training mode: no account or auth database is needed to enter the lab.
app.get('/api/workspace', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ status: 'success', data: { labMode, ...(labMode && { user: labUser }) } });
});

// auth middleware - checks token before proxying
app.use('/api', (req, res, next) => {
  if (labMode) {
    if (!process.env.JWT_SECRET) {
      return res.status(503).json({ status: 'error', message: 'Lab access requires JWT_SECRET to match the services.' });
    }
    // Downstream services retain their existing JWT and role middleware.
    // The gateway supplies the shared lab identity for every API request.
    req.headers.authorization = `Bearer ${jwt.sign({ id: labUser._id, email: labUser.email, role: labUser.role }, process.env.JWT_SECRET, { expiresIn: '5m' })}`;
  }
  // skip auth for public routes
  const isPublic = publicRoutes.some(route => req.originalUrl.startsWith(route));
  if (isPublic) return next();

  // strip any x-user-* headers a client tries to send so they can't be spoofed.
  // the gateway is the only thing allowed to set them.
  delete req.headers['x-user-id'];
  delete req.headers['x-user-role'];
  delete req.headers['x-user-email'];

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ status: 'error', message: 'No token provided' });
  }

  try {
    const token = authHeader.split(' ')[1];
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    // forward decoded user info downstream (for logging/tracing).
    // services still verify the JWT themselves - this is defense in depth.
    req.headers['x-user-id'] = decoded.id;
    req.headers['x-user-role'] = decoded.role;
    req.headers['x-user-email'] = decoded.email;
    next();
  } catch (err) {
    return res.status(401).json({ status: 'error', message: 'Invalid token' });
  }
});

// Aggregate the implemented services; admin/analytics is not implemented yet.
app.get('/api/services', async (req, res) => {
  const labels = { auth: 'Authentication', patient: 'Patients', doctor: 'Care team', appointment: 'Appointments', emr: 'Medical records', lab: 'Laboratory', pharmacy: 'Pharmacy', billing: 'Billing', notification: 'Notifications' };
  const statuses = await Promise.all(Object.entries(labels).map(async ([id, name]) => {
    const started = Date.now();
    try {
      const response = await fetch(new URL('/health', services[id]), { signal: AbortSignal.timeout(3000) });
      const body = await response.json();
      return { id, name, status: response.ok && body.status === 'ok' ? 'online' : 'offline', latencyMs: Date.now() - started };
    } catch {
      return { id, name, status: 'offline', latencyMs: Date.now() - started };
    }
  }));
  res.set('Cache-Control', 'no-store');
  res.json({ status: 'success', data: { services: statuses, checkedAt: new Date().toISOString() } });
});

// proxy helper
const proxy = (prefix, target) => {
  app.use(prefix, createProxyMiddleware({
    target,
    changeOrigin: true,
    pathRewrite: (path) => `${prefix}${path}`,
    on: {
      error: (err, req, res) => {
        res.status(503).json({ status: 'error', message: 'Service unavailable' });
      }
    }
  }));
};

// setup all proxies
proxy('/api/auth', services.auth);
proxy('/api/patients', services.patient);
proxy('/api/doctors', services.doctor);
proxy('/api/appointments', services.appointment);
proxy('/api/emr', services.emr);
proxy('/api/lab', services.lab);
proxy('/api/pharmacy', services.pharmacy);
proxy('/api/billing', services.billing);
proxy('/api/notifications', services.notification);
proxy('/api/admin', services.admin);

// 404
app.use((req, res) => {
  res.status(404).json({ status: 'error', message: 'Route not found' });
});

export default app;
