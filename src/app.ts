import express, { NextFunction, Request, Response } from "express";
import cors, { CorsOptions } from "cors";
import helmet from "helmet";
import path from "path";
import rateLimit from "express-rate-limit";
import dotenv from "dotenv";
import fs from "fs";
import { isIP } from "node:net";

// Routes
import { userRoutes } from "./app/modules/auth/user.routes";
import { financialRoutes } from "./app/modules/financial-Information/financial.routes";
import { medicalRoutes } from "./app/modules/medical-Information/medical.routes";
import { digitalRoutes } from "./app/modules/digital-Information/digital.routes";
import { personalRoutes } from "./app/modules/personal-Information/personal.routes";
import { homeautoRoutes } from "./app/modules/homeAuto-Information/homeauto.routes";
import { ReportRoutes } from "./app/modules/report-Information/report.routes";
import { PackageRoutes } from "./app/modules/package/package.routes";
import { SubscriptionRoutes } from "./app/modules/subscriptions-information/subscriptions.routes";
import { profileRoutes } from "./app/modules/Profile-Information/profile.routes";
import { ReviewRoutes } from "./app/modules/reviews/reviews.routes";
import connectionRoutes from "./app/modules/connections/connection.routes";
import { AuditLogRoutes } from "./app/modules/audit-log/auditLog.routes";
import { SupportRoutes } from "./app/modules/support/support.routes";
import { ChecklistRoutes } from "./app/modules/checklist/checklist.routes";
import { SupportRequestRoutes } from "./app/modules/support-request/support-request.routes";
import { AdminRouter } from "./app/modules/admin/admin.routes";
import { authRoutes } from "./app/modules/authForgotPassword/authForgot.routes";

// Controllers / middleware / helpers
import { SubscriptionController } from "./app/modules/subscriptions-information/subscriptions.controller";
import { startSubscriptionExpireCron } from "./app/modules/subscriptions-information/subscriptionExpire.cron";
import errorHandler from "./app/middleware/errorHandler";
import { requestLogger } from './helpers/requestLogger';

// express-fileupload does not ship TypeScript declarations.
// @ts-expect-error -- package is used as runtime Express middleware.
import fileUpload from "express-fileupload";

dotenv.config();

const app = express();

/*
|--------------------------------------------------------------------------
| Stripe webhook
|--------------------------------------------------------------------------
| Stripe requires the unparsed raw request body. This must remain before
| express.json(), otherwise webhook signature verification can break.
|--------------------------------------------------------------------------
*/
app.post(
  "/api/v1/subscriptions/webhook",
  express.raw({ type: "application/json" }),
  SubscriptionController.stripeWebhookHandler
);

/*
|--------------------------------------------------------------------------
| App settings
|--------------------------------------------------------------------------
*/
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));

/*
|--------------------------------------------------------------------------
| CORS — must run before normal middleware, auth, rate limiting, and routes
|--------------------------------------------------------------------------
*/
const allowedOrigins = new Set(
  (process.env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean)
);

if (allowedOrigins.size === 0) {
  throw new Error(
    "ALLOWED_ORIGINS must contain at least one frontend origin."
  );
}

const corsOptions: CorsOptions = {
  origin: (origin, callback) => {
    if (!origin) {
      return callback(null, true);
    }

    if (allowedOrigins.has(origin)) {
      return callback(null, true);
    }

    return callback(
      new Error(`CORS blocked this origin: ${origin}`)
    );
  },
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
  maxAge: 86400,
  optionsSuccessStatus: 204,
};

app.use(cors(corsOptions));

/*
|--------------------------------------------------------------------------
| Staging IP restriction
|--------------------------------------------------------------------------
*/
const restrictTestIPs =
  process.env.RESTRICT_TEST_IPS === "true";

const allowedIPs = new Set(
  (process.env.ALLOWED_TEST_IPS || "")
    .split(",")
    .map((ip) => ip.trim())
    .filter(Boolean)
);

if (restrictTestIPs && allowedIPs.size === 0) {
  throw new Error(
    "ALLOWED_TEST_IPS must be configured when RESTRICT_TEST_IPS=true."
  );
}

if (restrictTestIPs) {
  for (const ip of allowedIPs) {
    if (isIP(ip) === 0) {
      throw new Error(
        `Invalid IP address in ALLOWED_TEST_IPS: ${ip}`
      );
    }
  }
}

app.use(
  (req: Request, res: Response, next: NextFunction) => {
    if (!restrictTestIPs) {
      return next();
    }

    if (req.method === "OPTIONS") {
      return next();
    }

    // Assumes requests arrive through Render's public ingress.
    const clientIP = req.get("CF-Connecting-IP")?.trim();

    if (
      !clientIP ||
      isIP(clientIP) === 0 ||
      !allowedIPs.has(clientIP)
    ) {
      res.status(403).json({
        error: "Access denied",
        message: "Your IP is not authorized to access this API.",
      });
      return;
    }

    next();
  }
);
/*
|--------------------------------------------------------------------------
| Body parsing and security
|--------------------------------------------------------------------------
*/
app.use(express.json({ limit: "50mb" }));

app.use(
  helmet({
    crossOriginEmbedderPolicy: false,
  })
);

/*
|--------------------------------------------------------------------------
| Rate limiting and request logging
|--------------------------------------------------------------------------
*/
const limiter = rateLimit({
  windowMs: 20 * 60 * 1000,
  max: 100,
});

app.use(limiter);
app.use(requestLogger);

/*
|--------------------------------------------------------------------------
| File uploads
|--------------------------------------------------------------------------
*/
app.use(
  fileUpload({
    createParentPath: true,
  })
);
/*
|--------------------------------------------------------------------------
| Uploaded files
|--------------------------------------------------------------------------
*/
app.use("/uploads", (req: Request, res: Response, next: NextFunction) => {
  const origin = req.headers.origin;

  if (origin && allowedOrigins.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }

  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");

  return next();
});

const uploadsDir =
  process.env.UPLOADS_DIR ||
  path.join(process.cwd(), "uploads");

app.use(
  "/uploads",
  express.static(uploadsDir, {
    setHeaders: (res: Response) => {
      res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    },
  })
);

/*
|--------------------------------------------------------------------------
| Health check
|--------------------------------------------------------------------------
| Use this for a lightweight service-status check and potential keep-alive.
|--------------------------------------------------------------------------
*/
app.get("/health", (_req: Request, res: Response) => {
  return res.status(200).json({
    status: "ok",
    timestamp: new Date().toISOString(),
  });
});

app.get("/debug/uploads", (_req, res) => {
  const files = fs.existsSync(uploadsDir)
    ? fs.readdirSync(uploadsDir)
    : [];

  res.json({
    uploadsDir,
    exists: fs.existsSync(uploadsDir),
    files,
  });
});

/*
|--------------------------------------------------------------------------
| API routes
|--------------------------------------------------------------------------
*/
app.use("/api/v1", userRoutes);
app.use("/api/v1", financialRoutes);
app.use("/api/v1", medicalRoutes);
app.use("/api/v1", profileRoutes);
app.use("/api/v1", personalRoutes);
app.use("/api/v1", homeautoRoutes);
app.use("/api/v1", ReportRoutes);
app.use("/api/v1", PackageRoutes);
app.use("/api/v1/subscriptions", SubscriptionRoutes);
app.use("/api/v1", ReviewRoutes);
app.use("/api/v1", connectionRoutes);
app.use("/api/v1", digitalRoutes);
app.use("/api/v1/audit-logs", AuditLogRoutes);
app.use("/api/v1", SupportRoutes);
app.use("/api/v1", ChecklistRoutes);
app.use("/api/v1", SupportRequestRoutes);
app.use("/api/v1", AdminRouter);
// app.use("/api/v1/", authRoutes);

/*
|--------------------------------------------------------------------------
| Basic routes
|--------------------------------------------------------------------------
*/
app.get("/", (_req: Request, res: Response) => {
  return res.send("Hello from Render!");
});

app.get("/test-error", (_req: Request, _res: Response) => {
  throw new Error("This is a test error");
});

/*
|--------------------------------------------------------------------------
| Error handler — must be last
|--------------------------------------------------------------------------
*/
app.use(errorHandler);

/*
|--------------------------------------------------------------------------
| Background jobs
|--------------------------------------------------------------------------
*/
startSubscriptionExpireCron();

export default app;