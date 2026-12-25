import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import rateLimit from "express-rate-limit";
import jwt from "jsonwebtoken";
import { randomUUID } from "node:crypto";
import AppError from "./common/utils/appError.js";
import { fileURLToPath } from "node:url";
import { errorHandler, verifyToken } from "./common/index.js";
import { connectDb, dbReady } from "./config/db.js";
import { isLabModeEnabled, validateJwtSecret } from "./config/security.js";
import authRoutes from "./modules/auth/routes/authRoutes.js";
import patientRoutes from "./modules/patients/routes/patientRoutes.js";
import doctorRoutes from "./modules/doctors/routes/doctorRoutes.js";
import appointmentRoutes from "./modules/appointments/routes/appointmentRoutes.js";
import emrRoutes from "./modules/emr/routes/emrRoutes.js";
import labRoutes from "./modules/lab/routes/labRoutes.js";
import pharmacyRoutes from "./modules/pharmacy/routes/pharmacyRoutes.js";
import billingRoutes from "./modules/billing/routes/billingRoutes.js";
import notificationRoutes from "./modules/notifications/routes/notificationRoutes.js";

validateJwtSecret(process.env.JWT_SECRET);

const app = express();
// Keep query parameters as strings so objects cannot be interpreted as Mongo operators.
app.set("query parser", "simple");
const labMode = isLabModeEnabled(process.env);
const labUser = {
  _id: "000000000000000000000001",
  firstName: "Student",
  lastName: "Workspace",
  email: "student@example.invalid",
  role: "admin",
};

// Behind a hosting proxy (Vercel) trust one hop so rate limiting sees real client IPs.
if (process.env.VERCEL) app.set("trust proxy", 1);

app.use(helmet());
app.use(cors());
app.use((req, res, next) => {
  req.requestId = randomUUID();
  res.set("X-Request-ID", req.requestId);
  next();
});
morgan.token("request-id", req => req.requestId);
app.use(morgan(":method :url :status :response-time ms :request-id"));

// Serve the browser app, independent of the working directory.
// Static assets do not consume the API rate limit; /api remains protected below.
app.use(express.static(fileURLToPath(new URL("../public/", import.meta.url))));

// rate limiting
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  message: { status: "error", message: "Too many requests, slow down" },
});
app.use(limiter);

app.use(express.json());
app.use((req, res, next) => {
  for (const [key, value] of Object.entries(req.query)) {
    if (typeof value !== "string" || !/^[A-Za-z][A-Za-z0-9_]*$/.test(key)) {
      return next(new AppError("Invalid query parameters", 400));
    }
  }
  next();
});

// health check
app.get("/health", (req, res) => {
  res.json({ status: "ok", service: "hms-medico" });
});
app.get("/ready", async (req, res, next) => {
  res.set("Cache-Control", "no-store");
  try {
    if (process.env.LAZY_DB === "true" || process.env.VERCEL) await connectDb();
    res.status(dbReady() ? 200 : 503).json({ status: dbReady() ? "ok" : "unavailable", database: dbReady() ? "connected" : "disconnected", requestId: req.requestId });
  } catch { next(new AppError("Database unavailable. Please try again shortly.", 503)); }
});

// Explicit training mode: no account or auth database is needed to enter the lab.
app.get("/api/workspace", (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({
    status: "success",
    data: { labMode, ...(labMode && { user: labUser }) },
  });
});

// Serverless hosts (Vercel) connect lazily on the first request.
// Locally, server.js connects before listening.
if (process.env.LAZY_DB === "true" || process.env.VERCEL) {
  app.use("/api", async (req, res, next) => {
    try {
      await connectDb();
      next();
    } catch (err) {
      console.error("Database connection failed:", err.message);
      next(new AppError("Database unavailable. Please try again shortly.", 503));
    }
  });
}

// Lab mode: every API request carries a short-lived signed administrator token,
// so the normal JWT and role middleware in each module keeps working unchanged.
app.use("/api", (req, res, next) => {
  if (!labMode) return next();
  if (!process.env.JWT_SECRET) {
    return res
      .status(503)
      .json({
        status: "error",
        message: "Lab access requires JWT_SECRET to be set.",
      });
  }
  req.headers.authorization = `Bearer ${jwt.sign(
    {
      id: labUser._id,
      email: labUser.email,
      role: labUser.role,
      type: "access",
      tokenVersion: 0,
      labMode: true,
    },
    process.env.JWT_SECRET,
    { expiresIn: "5m" }
  )}`;
  next();
});

// Module status for the "Service status" page. A module is online when the database is connected.
const modules = {
  auth: "Authentication",
  patient: "Patients",
  doctor: "Care team",
  appointment: "Appointments",
  emr: "Medical records",
  lab: "Laboratory",
  pharmacy: "Pharmacy",
  billing: "Billing",
  notification: "Notifications",
};
app.get("/api/services", verifyToken, (req, res) => {
  const status = dbReady() ? "online" : "offline";
  res.set("Cache-Control", "no-store");
  res.json({
    status: "success",
    data: {
      services: Object.entries(modules).map(([id, name]) => ({
        id,
        name,
        status,
        latencyMs: 0,
      })),
      checkedAt: new Date().toISOString(),
    },
  });
});

// feature modules
app.use("/api/auth", authRoutes);
app.use("/api/patients", patientRoutes);
app.use("/api/doctors", doctorRoutes);
app.use("/api/appointments", appointmentRoutes);
app.use("/api/emr", emrRoutes);
app.use("/api/lab", labRoutes);
app.use("/api/pharmacy", pharmacyRoutes);
app.use("/api/billing", billingRoutes);
app.use("/api/notifications", notificationRoutes);

// 404
app.use((req, res) => {
  res.status(404).json({ status: "error", message: "Route not found", requestId: req.requestId });
});

app.use(errorHandler);

export default app;
