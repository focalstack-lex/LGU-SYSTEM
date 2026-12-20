require("dotenv").config();
const express    = require("express");
const cors       = require("cors");
const path       = require("path");
const helmet     = require("helmet");
const { rateLimit, ipKeyGenerator } = require("express-rate-limit");

const eventsRouter        = require("./routes/events");
const transactionsRouter  = require("./routes/transactions");
const reportsRouter       = require("./routes/reports");
const announcementsRouter = require("./routes/announcements");
const adminRouter         = require("./routes/admin");
const unitsRouter         = require("./routes/units");
const curriculumRouter    = require("./routes/curriculum");
const enrollmentRouter    = require("./routes/enrollment");
const facultyRouter       = require("./routes/faculty");
const { router: notificationsRouter } = require("./routes/notifications");
const publicRouter        = require("./routes/public");
const feedbackRouter      = require("./routes/feedback");
const cvRouter            = require("./routes/cv");
const keepAlive           = require("./lib/keepAlive");
const { wrapHandler, catchAsync } = require("./lib/asyncRoutes");
const authMiddleware      = wrapHandler(require("./middleware/auth"));

const app  = express();
const PORT = process.env.PORT || 3000;

// Trust the proxy hop (Render/Vercel) so req.ip reflects the real client
// IP - required for per-IP rate limiting to work behind a reverse proxy.
// Configurable via TRUST_PROXY environment variable (defaults to 1).
app.set('trust proxy', Number(process.env.TRUST_PROXY) || 1);

// =============================================
// Security: Helmet (sets 11+ security headers)
// =============================================
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc:   ["'self'"],
      scriptSrc:    ["'self'",
                     "https://cdn.jsdelivr.net",
                     "https://cdnjs.cloudflare.com",
                     "https://fonts.googleapis.com",
                     "https://apis.google.com",
                     "https://accounts.google.com"],
      scriptSrcAttr: ["'none'"],
      styleSrc:     ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      fontSrc:      ["'self'", "https://fonts.gstatic.com"],
      imgSrc:       ["'self'", "data:", "https://hchkfunaofyoualrdnkk.supabase.co", "https://lh3.googleusercontent.com"],
      connectSrc:   ["'self'",
                     "https://hchkfunaofyoualrdnkk.supabase.co",
                     "wss://hchkfunaofyoualrdnkk.supabase.co",
                     "https://api.brevo.com",
                     "https://api.sendinblue.com",
                     "https://api.iconify.design",
                     "https://accounts.google.com",
                     "https://identitytoolkit.googleapis.com"],
      frameSrc:     ["https://accounts.google.com"],
      objectSrc:    ["'none'"],
    }
  },
  crossOriginEmbedderPolicy: false, // needed for Supabase realtime
  referrerPolicy: {
    policy: 'strict-origin-when-cross-origin',
  },
  permissionsPolicy: {
    features: {
      camera:      [],
      microphone:  [],
      geolocation: [],
    },
  },
}));

// =============================================
// CORS - strict allowlist only.
// credentials stays false on purpose: auth is Bearer-token based (no cookies,
// no HTTP auth), so cross-origin requests can never carry ambient credentials.
// Vercel preview deployments are matched only against this project's own
// subdomain prefix, not the whole .vercel.app TLD.
// =============================================
const ALLOWED_ORIGINS = [
  'http://localhost:3000',
  'https://lgu-system-eight.vercel.app',
  'https://lgu-system.onrender.com',
  'https://coelgu.tech',
  'https://www.coelgu.tech',
  'https://coelgu-system.engineer',
  'https://www.coelgu-system.engineer',
];
const VERCEL_PREVIEW_RE = /^https:\/\/lgu-system[a-z0-9-]*\.vercel\.app$/;

app.use(cors({
  origin: (origin, callback) => {
    if (!origin) return callback(null, true);
    if (ALLOWED_ORIGINS.includes(origin) || VERCEL_PREVIEW_RE.test(origin)) {
      return callback(null, true);
    }
    // Omitting the ACAO header makes the browser reject the request.
    return callback(null, false);
  },
  credentials: false,
}));

// =============================================
// Body parsing - with size limits (prevents DoS)
// =============================================
app.use(express.json({ limit: '50kb' }));
app.use(express.urlencoded({ extended: true, limit: '50kb' }));

// =============================================
// Rate Limiting
// =============================================
// Global cap - 5000 req / 15 min per IP (calibrated for shared campus Wi-Fi NAT gateways with 500+ students)
const globalLimiter = rateLimit({
  windowMs:         15 * 60 * 1000, // 15 minutes
  max:              5000,
  standardHeaders:  true,
  legacyHeaders:    false,
  message:          { error: 'Too many requests from this network. Please wait a few minutes and try again.' },
  skip: (req) => req.originalUrl === '/api/health', // exempt health check
});
app.use('/api/', globalLimiter);

// Sensitive operations with high blast radius (email blasts, bulk imports,
// role changes, budget transfers) - tight per-IP cap, applied before auth.
// Note: req.path here is stripped of the '/api' mount prefix. Express also
// routes '/events/' and '/EVENTS' to the same handler, so the path is
// normalized first; otherwise either spelling skips this limiter.
const SENSITIVE_POSTS = ['/events', '/announcements', '/transactions/bulk', '/admin/budget-transfer', '/admin/backfill-approval-emails'];
const normalizePath = (p) => p.toLowerCase().replace(/\/+$/, '');
const sensitiveLimiter = rateLimit({
  windowMs:         10 * 60 * 1000, // 10 minutes
  max:              20,
  standardHeaders:  true,
  legacyHeaders:    false,
  message:          { error: 'Too many sensitive operations. Please slow down.' },
  skip: (req) => {
    const path = normalizePath(req.path);
    return !(
      (req.method === 'POST' && SENSITIVE_POSTS.includes(path)) ||
      (req.method === 'PATCH' && /^\/admin\/users\/[^/]+\/role$/.test(path))
    );
  },
});
app.use('/api/', sensitiveLimiter);

// Write cap - 100 mutating requests / 5 min, keyed by authenticated user
// (falls back to IP). Only counts POST/PATCH/DELETE; mounted after auth.
const writeLimiter = rateLimit({
  windowMs:        5 * 60 * 1000, // 5 minutes
  max:             100,
  standardHeaders: true,
  legacyHeaders:   false,
  message:         { error: 'Too many write requests. Slow down.' },
  keyGenerator:    (req) => req.user?.id || ipKeyGenerator(req.ip),
});

// Wrapper so a limiter only counts mutating requests (GET/HEAD/OPTIONS pass through).
function onlyWrites(limiter) {
  return (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    return limiter(req, res, next);
  };
}

// =============================================
// Serve static frontend files
// The Vite build in client/dist (npm run client:build) is served when it
// exists; otherwise the raw client/ source, so the server still runs
// without a build step. Decided once at startup.
// =============================================
const builtClientDir = path.join(__dirname, "../client/dist");
const clientDir = require("fs").existsSync(path.join(builtClientDir, "index.html"))
  ? builtClientDir
  : path.join(__dirname, "../client");
console.log(`Serving frontend from ${path.relative(path.join(__dirname, ".."), clientDir)}`);

// Build/config files that must never be downloadable. Without a dist build the
// raw client/ tree is served, and that tree contains package.json,
// vite.config.mjs and editor backups.
const BLOCKED_STATIC = /^\/(?:package(?:-lock)?\.json|vite\.config\.mjs|.+\.bak)$/i;
app.use((req, res, next) => (
  BLOCKED_STATIC.test(req.path) ? res.status(404).end() : next()
));
app.get(["/", "/home", "/home/"], (req, res) => res.sendFile(path.join(clientDir, "landing.html")));
app.get(["/portal", "/portal/"], (req, res) => res.sendFile(path.join(clientDir, "index.html")));
app.use(express.static(clientDir));

// Standalone portal pages - static handler can't resolve extensionless
// directory paths to their .html files, so route them explicitly.
const feedbackDir = path.join(clientDir, "feedback");
app.get(["/feedback", "/feedback/"],        (req, res) => res.sendFile(path.join(feedbackDir, "index.html")));
app.get(["/feedback/view", "/feedback/view/"], (req, res) => res.sendFile(path.join(feedbackDir, "view", "index.html")));
app.get(["/faculty", "/faculty/"],           (req, res) => res.sendFile(path.join(clientDir, "faculty.html")));
app.get(["/cv-builder", "/cv-builder/"],     (req, res) => res.sendFile(path.join(clientDir, "cv-builder.html")));
app.get(["/cv-verify", "/cv-verify/"],       (req, res) => res.sendFile(path.join(clientDir, "cv-verify.html")));
app.get(["/transparency", "/transparency/"], (req, res) => res.sendFile(path.join(clientDir, "transparency.html")));
app.get(["/profile", "/profile/"],           (req, res) => res.sendFile(path.join(clientDir, "profile.html")));
app.get(["/legal", "/legal/"],               (req, res) => res.sendFile(path.join(clientDir, "legal.html")));

// =============================================
// Public Routes
// =============================================
app.get("/api/health", (req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});
app.use("/api/public", catchAsync(publicRouter));
app.use("/api/feedback", catchAsync(feedbackRouter));

// =============================================
// Protected API Routes
// =============================================
app.use("/api/events",        authMiddleware, onlyWrites(writeLimiter), catchAsync(eventsRouter));
app.use("/api/transactions",  authMiddleware, onlyWrites(writeLimiter), catchAsync(transactionsRouter));
app.use("/api/reports",       authMiddleware, onlyWrites(writeLimiter), catchAsync(reportsRouter));
app.use("/api/announcements", authMiddleware, onlyWrites(writeLimiter), catchAsync(announcementsRouter));
app.use("/api/admin",         authMiddleware, onlyWrites(writeLimiter), catchAsync(adminRouter));
app.use("/api/units",         authMiddleware, onlyWrites(writeLimiter), catchAsync(unitsRouter));
app.use("/api/curriculum",    authMiddleware, onlyWrites(writeLimiter), catchAsync(curriculumRouter));
app.use("/api/enrollment",    authMiddleware, onlyWrites(writeLimiter), catchAsync(enrollmentRouter));
app.use("/api/faculty",       authMiddleware, onlyWrites(writeLimiter), catchAsync(facultyRouter));
app.use("/api/notifications", authMiddleware, onlyWrites(writeLimiter), catchAsync(notificationsRouter));
// CV routes authenticate per-route (the public /verify lookup has no auth) and
// apply their own per-user save limiter - a mount-level writeLimiter would run
// before auth and key on IP, i.e. one shared bucket for all of campus Wi-Fi.
app.use("/api/cv",            catchAsync(cvRouter));

// =============================================
// API 404 - must run before the SPA fallback.
// Without it, an unknown or misspelled /api path answers with index.html and
// status 200, so the client tries to JSON-parse an HTML document.
// =============================================
app.use("/api", (req, res) => {
  res.status(404).json({ error: `API endpoint not found: ${req.method} ${req.baseUrl}` });
});

// =============================================
// SPA Fallback
// =============================================
app.get("*", (req, res) => {
  res.sendFile(path.join(clientDir, "index.html"));
});

// =============================================
// Global Error Handler - never leak stack traces
// =============================================
app.use((err, req, res, next) => {
  // Log full error internally, never expose to client
  console.error("[Server Error]", err.message);
  // A response that already started (PDF/Excel stream) can only be aborted.
  if (res.headersSent) return next(err);
  res.status(err.status || 500).json({
    error: process.env.NODE_ENV === 'production'
      ? 'An internal server error occurred.'
      : err.message,
  });
});

app.listen(PORT, () => {
  console.log(`COE Budget System Server running on http://localhost:${PORT}`);
  const serverUrl = process.env.RENDER_EXTERNAL_URL || `http://localhost:${PORT}`;
  keepAlive.start(serverUrl);
});

module.exports = app;
