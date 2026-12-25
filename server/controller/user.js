const demo = require("../services/demo");
const bcrypt = require("bcryptjs");
const { membership } = require("../services/cities");
const { signIn, cookieOptions } = require("../middleware/auth");
const User = require("../models/user.model");
const generateToken = require("../utils/generateToken");
const { record } = require("../services/audit");
const {
  checkPassword,
  emailAddress,
  fail,
  errors,
  sendCode,
  verifyCode,
} = require("../services/challenges");
const mfa = require("../services/mfa");
const google = require("../services/google");
const invitations = require("../services/invitations");
const mail = require("../services/mail");

// Use the same password comparison cost when there is no password account.
const dummyHash = bcrypt.hashSync(
  require("node:crypto").randomBytes(32).toString("hex"),
  12,
);
function profile(user) {
  const {
    id,
    fullName,
    email,
    role,
    city,
    department,
    ward,
    level,
    profession,
    approvalStatus,
    isEmailVerified,
    mfaEnabled,
  } = user;
  return {
    id,
    _id: id,
    fullName,
    email,
    role,
    city,
    department,
    ward,
    level,
    profession,
    approvalStatus,
    isEmailVerified,
    mfaEnabled,
  };
}
function resident(body) {
  if (body.role !== undefined && body.role !== "User")
    fail("Only residents can register.", 403);
  const home = membership(body.city);
  if (
    !home ||
    typeof body.fullName !== "string" ||
    !body.fullName.trim() ||
    body.fullName.length > 160
  )
    fail("Enter your name and home city.");
  return { fullName: body.fullName.trim(), city: home.city, role: "User" };
}
async function session(res, user, status = 200) {
  if (
    !demo.ready(user) ||
    user.approvalStatus !== "APPROVED" ||
    !["User", "Staff", "Admin"].includes(user.role)
  )
    fail("Account inactive. Contact your municipality.", 403);
  await record(status === 201 ? "account.registered" : "login.success", user);
  signIn(res, generateToken(user));
  res.status(status).json({ user: profile(user) });
}
exports.register = async (req, res) => {
  const details = resident(req.body);
  const email = emailAddress(req.body.email);
  const { code, password } = req.body;
  if (code === undefined) {
    if (demo.local() && email === demo.email) fail("Use Sign in for the demo administrator.");
    await sendCode("signup", email);
    return res.status(202).json({ step: "signup-code" });
  }
  checkPassword(password);
  await verifyCode("signup", email, code);
  if (await User.exists({ email }))
    fail(
      "This address is already registered. Sign in with your original method.",
      409,
    );
  const user = await User.create({
    ...details,
    email,
    password,
    isEmailVerified: true,
  });
  return session(res, user, 201);
};
exports.login = async (req, res) => {
  const email = emailAddress(req.body.email);
  const { password, code } = req.body;
  const user = await User.findOne({ email }).select(
    "+password +sessionVersion",
  );
  if (
    typeof password !== "string" ||
    !password ||
    Buffer.byteLength(password) > 72 ||
    !(await bcrypt.compare(password, user?.password || dummyHash)) ||
    !user?.password
  ) {
    await record("login.failed", user, { threshold: 5, subject: email });
    fail("Invalid credentials.");
  }
  if (
    user.approvalStatus !== "APPROVED" ||
    !["User", "Staff", "Admin"].includes(user.role)
  )
    fail("Account inactive. Contact your municipality.", 403);
  if (user.demoAdmin) return session(res, user);
  // First access to an existing account and re-enrolment require inbox access.
  if (!user.isEmailVerified || (user.role !== "User" && !user.mfaEnabled)) {
    if (code === undefined) {
      await sendCode("login", email, user);
      return res.status(202).json({ step: "login-code" });
    }
    await verifyCode("login", email, code, user);
    user.isEmailVerified = true;
    await user.save();
    await record("email.verified", user);
  }
  if (user.role !== "User") return res.status(202).json(await mfa.begin(user));
  return session(res, user);
};
exports.secondFactor = async (req, res) =>
  session(res, await mfa.complete(req.body));
exports.accept = async (req, res) => {
  const user = await invitations.accept(req.body);
  res.status(202).json(await mfa.begin(user));
};
exports.forgot = async (req, res) => {
  const email = emailAddress(req.body.email);
  if (!mail.available()) fail(errors.mail, 503);
  const user = await User.findOne({
    email,
    isEmailVerified: true,
    approvalStatus: "APPROVED",
    password: { $exists: true },
  }).select("+sessionVersion");
  // Do not reveal account existence through SMTP latency or delivery errors.
  res.status(202).json({
    step: "reset",
    message:
      "If this email has a verified password account, a code will arrive shortly.",
  });
  if (user)
    await sendCode("reset", email, user).catch(() =>
      record("reset.delivery_failed", user, { flag: true }),
    );
};
exports.reset = async (req, res) => {
  const email = emailAddress(req.body.email);
  const { password, code } = req.body;
  checkPassword(password);
  const user = await User.findOne({
    email,
    isEmailVerified: true,
    approvalStatus: "APPROVED",
    password: { $exists: true },
  }).select("+sessionVersion");
  if (!user) fail(errors.invalid);
  await verifyCode("reset", email, code, user);
  const updated = await User.updateOne(
    { _id: user.id, sessionVersion: user.sessionVersion || { $in: [0, null] } },
    {
      $set: { password: await bcrypt.hash(password, 12) },
      $inc: { sessionVersion: 1 },
    },
  );
  if (!updated.modifiedCount) fail(errors.invalid);
  req.io.in(user.id).disconnectSockets(true);
  await record("password.reset", user);
  res.status(200).json({
    step: "login",
    message: "Password updated. Sign in with your new password.",
  });
};
exports.google = async (req, res) => {
  const identity = await google.identity(req);
  const existing = await User.findOne({ googleId: identity.googleId }).select(
    "+sessionVersion",
  );
  if (existing) {
    if (existing.role !== "User" || existing.email !== identity.email)
      fail("Use your original sign-in method.", 403);
    res.clearCookie(google.cookie, cookieOptions);
    return session(res, existing);
  }
  if (await User.exists({ email: identity.email }))
    fail(
      "This address already has an account. Use your original sign-in method.",
      409,
    );
  if (req.body.city === undefined)
    return res.status(202).json({
      step: "google-city",
      fullName: identity.fullName,
      email: identity.email,
    });
  const user = await User.create({
    ...identity,
    ...resident(req.body),
    isEmailVerified: true,
  });
  res.clearCookie(google.cookie, cookieOptions);
  return session(res, user, 201);
};
exports.getMe = async (req, res) => {
  const user = await User.findById(req.user.id);
  if (!user) fail("Please sign in again.", 401);
  res.json(profile(user));
};
