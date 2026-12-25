const demo = require("../services/demo");
const jwt = require("jsonwebtoken");
const User = require("../models/user.model");
const name = "urban_session";
const options = {
  httpOnly: true,
  secure: Boolean(process.env.RENDER) || process.env.NODE_ENV === "production",
  sameSite: "lax",
  path: "/",
};
exports.cookieOptions = options;
exports.signIn = (res, token) =>
  res.cookie(name, token, { ...options, maxAge: 7 * 86400000 });
exports.logout = (req, res) => res.clearCookie(name, options).sendStatus(204);
exports.authenticate = async (token) => {
  const { id, exp, version, role } = jwt.verify(token, process.env.JWT_SECRET, {
    algorithms: ["HS256"],
  });
  const user = await User.findById(id).select(
    "_id email demoAdmin role approvalStatus city fullName department ward level profession isEmailVerified mfaEnabled +sessionVersion",
  );
  if (
    !user ||
    !demo.ready(user) ||
    version !== user.sessionVersion ||
    role !== user.role ||
    !["Admin", "User", "Staff"].includes(user.role) ||
    user.approvalStatus !== "APPROVED"
  )
    throw Error("Unauthorized");
  return { user, exp };
};
exports.protect = async (req, res, next) => {
  try {
    const token =
      req.cookies?.[name] ||
      req.get("authorization")?.match(/^Bearer (\S+)$/)?.[1];
    req.user = (await exports.authenticate(token)).user;
  } catch {
    return res.status(401).json({ message: "Please sign in again." });
  }
  next();
};
exports.requireRole =
  (...roles) =>
  (req, res, next) => {
    if (roles.includes(req.user?.role)) return next();
    require("../services/audit")
      .record("access.denied", req.user, { flag: true })
      .then(() => res.sendStatus(403), next);
  };
