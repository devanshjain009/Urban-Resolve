require("dotenv").config();
const express = require("express");
const path = require("node:path");
const http = require("node:http");
const mongoose = require("mongoose");
const helmet = require("helmet");
const cookies = require("cookie-parser");
const { rateLimit } = require("express-rate-limit");
const { initSocket } = require("./socket");
const { protect, requireRole } = require("./middleware/auth");
const { scheduleSlaMonitoring } = require("./jobs/slaMonitor");
const app = express();
const server = http.createServer(app);
const { origin, redirectFrontend } = require("./services/origin");
const io = initSocket(server, origin);
app.disable("x-powered-by");
if (process.env.RENDER) app.set("trust proxy", 1);
app.set("query parser", "simple");
app.use(
  helmet({
    crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" },
    referrerPolicy: { policy: "strict-origin-when-cross-origin" },
    contentSecurityPolicy: {
      directives: {
        "script-src": ["'self'", "https://accounts.google.com/gsi/client"],
        "frame-src": ["'self'", "https://accounts.google.com/gsi/"],
        "style-src": [
          "'self'",
          "'unsafe-inline'",
          "https://accounts.google.com/gsi/style",
        ],
        "img-src": [
          "'self'",
          "data:",
          "blob:",
          "https://*.tile.openstreetmap.org",
          "https://tile.openstreetmap.org",
          "https://unpkg.com",
        ],
        "connect-src": [
          "'self'",
          "https://accounts.google.com/gsi/",
          origin.replace(/^http/, "ws"),
          "https://nominatim.openstreetmap.org",
          "https://router.project-osrm.org",
        ],
        "upgrade-insecure-requests": process.env.RENDER ? [] : null,
      },
    },
  }),
);
app.use(cookies());
app.use("/api", (req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (
    !["GET", "HEAD"].includes(req.method) &&
    ((req.headers.origin && req.headers.origin !== origin) ||
      req.headers["sec-fetch-site"] === "cross-site")
  )
    return res.sendStatus(403);
  if (
    Object.values(req.query).some(
      (v) => typeof v !== "string" || v.length > 160,
    )
  )
    return res.sendStatus(400);
  req.io = io;
  next();
});
app.use(express.json({ limit: "64kb" }));
app.use("/api", rateLimit({ windowMs: 60000, limit: 180 }));
app.use(
  [
    "/api/auth/login",
    "/api/auth/register",
    "/api/users/login",
    "/api/users/register",
  ],
  rateLimit({
    windowMs: 900000,
    limit: 25,
    skipSuccessfulRequests: true,
    message: { message: "Too many attempts. Try again in 15 minutes." },
  }),
);
app.get("/api/health", (_, res) =>
  res.status(mongoose.connection.readyState === 1 ? 200 : 503).json({
    ready: mongoose.connection.readyState === 1,
    analysis: Boolean(process.env.GEMINI_API_KEY),
  }),
);
app.use("/api/auth", require("./routes/auth"));
app.use("/api/users", require("./routes/auth"));
app.use("/api/public", require("./routes/publicRoutes"));
app.use("/api/complaints", require("./routes/complaints"));
app.get(
  "/api/audit",
  protect,
  requireRole("Admin"),
  require("./services/audit").list,
);
app.use("/api/staff", protect, requireRole("Admin"), require("./routes/staff"));
app.use("/api/notifications", require("./routes/notifications"));
app.get("/uploads/:kind/:id", protect, require("./middleware/files").download);
app.use(["/api", "/uploads"], (_, res) => res.sendStatus(404));
if (redirectFrontend) {
  // Returning visitors can bypass a sleeping Render instance. Keep query
  // strings and invitation links out of the browser's redirect cache.
  app.get("*", (req, res) => {
    if (req.originalUrl === "/") {
      res.set("Cache-Control", "private, max-age=2592000");
      return res.redirect(308, origin + "/");
    }
    res.set("Cache-Control", "no-store");
    return res.redirect(302, origin + req.originalUrl);
  });
} else {
  const dist = path.resolve(__dirname, "../client/dist");
  app.use(express.static(dist));
  app.get("*", (_, res) => res.sendFile(path.join(dist, "index.html")));
}
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const bad =
    err.name === "MulterError" || err.status === 400 || err.status === 413;
  res.status(bad ? 400 : 500).json({
    message: bad ? "Invalid input or file too large." : "Request failed.",
  });
});
if (require.main === module) {
  if (!process.env.JWT_SECRET || !process.env.MONGODB_URI)
    throw Error("Configure JWT_SECRET and MONGODB_URI");
  require("./services/mfa").key();
  const mail = require("./services/mail");
  if (!mail.available())
    console.warn(
      "Email verification unavailable. Set SMTP_HOST and MAIL_FROM or see the local development mailbox in README.md.",
    );
  if (mail.localMailbox())
    console.info("Development emails are saved under server/.dev-mail/");
  mongoose
    .connect(process.env.MONGODB_URI)
    .then(() => require("./services/cities").loadCities())
    .then(() => {
      server.listen(
        process.env.PORT || 5000,
        (mail.localMailbox() || require("./services/demo").local()) ? "127.0.0.1" : undefined,
      );
      scheduleSlaMonitoring();
    })
    .catch(() => {
      console.error("Database or boundary setup failed");
      process.exit(1);
    });
}
module.exports = { app, server, io };
