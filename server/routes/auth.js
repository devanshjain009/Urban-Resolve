const router = require("express").Router();
const { rateLimit } = require("express-rate-limit");
const controller = require("../controller/user");
const { protect, logout } = require("../middleware/auth");
const guard = (fn) => (req, res, next) => {
  req.body ??= {};
  Promise.resolve(fn(req, res)).catch((err) => {
    if (res.headersSent) return next(err);
    if (err.publicStatus)
      return res.status(err.publicStatus).json({ message: err.message });
    if (err.code === 11000)
      return res
        .status(409)
        .json({ message: "This account already exists. Please sign in." });
    next(err);
  });
};
const limit = rateLimit({
  windowMs: 900000,
  limit: 40,
  message: { message: "Too many attempts. Try again in 15 minutes." },
});
const emails = rateLimit({
  windowMs: 900000,
  limit: 15,
  skip: (req) => req.path === "/register" && req.body?.code !== undefined,
  message: { message: "Too many requests. Try again in 15 minutes." },
});
router.get("/options", require("../services/google").options);
router.post(
  "/register",
  require("multer")({ limits: { fields: 10, fieldSize: 512 } }).none(),
  emails,
  guard(controller.register),
);
router.post("/login", limit, guard(controller.login));
router.post("/forgot-password", emails, guard(controller.forgot));
router.post("/reset-password", limit, guard(controller.reset));
router.post("/google", limit, guard(controller.google));
router.post("/accept-invite", limit, guard(controller.accept));
router.post("/mfa", limit, guard(controller.secondFactor));
router.get(
  "/session",
  (req, res, next) => (req.cookies.urban_session ? next() : res.json(null)),
  protect,
  guard(controller.getMe),
);
router.get("/me", protect, guard(controller.getMe));
router.post("/logout", logout);
module.exports = router;
