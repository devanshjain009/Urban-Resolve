const {
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} = require("node:crypto");
const mongoose = require("mongoose");
const mail = require("./mail");
const { record } = require("./audit");

const schema = new mongoose.Schema(
  {
    _id: String,
    purpose: String,
    email: String,
    owner: mongoose.Schema.Types.ObjectId,
    version: Number,
    digest: String,
    attempts: Number,
    sentAt: Date,
    secret: String,
    invite: {
      fullName: String,
      department: String,
      profession: String,
      level: Number,
      ward: String,
      city: String,
    },
    expires: { type: Date, expires: 0 },
  },
  { versionKey: false },
);
schema.index({ purpose: 1, digest: 1 });
const Challenge = mongoose.model("AuthChallenge", schema);
const randomToken = () => randomBytes(32).toString("base64url");
const hash = (value) =>
  createHmac("sha256", process.env.JWT_SECRET)
    .update("challenge:" + value)
    .digest("hex");
const errors = {
  invalid: "This code is invalid or expired. Request a new one if needed.",
  mail: "Email delivery is unavailable. Please try again later.",
};
function fail(message, status = 400) {
  throw Object.assign(new Error(message), { publicStatus: status });
}
function emailAddress(input) {
  if (typeof input !== "string") fail("Enter a valid email address.");
  const email = input.trim().toLowerCase();
  if (
    email.length > 160 ||
    !/^[a-z0-9_%+.'-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(email) ||
    email.includes("..") ||
    email.startsWith(".") ||
    email.includes(".@")
  )
    fail("Enter a valid email address.");
  return email;
}
function checkPassword(password) {
  if (
    typeof password !== "string" ||
    password.length < 12 ||
    Buffer.byteLength(password) > 72 ||
    !/[a-z]/.test(password) ||
    !/[A-Z]/.test(password) ||
    !/[0-9]/.test(password) ||
    !/[^\w\s]|_/.test(password)
  )
    fail(
      "Use 12 or more characters with uppercase, lowercase, a number and a symbol. Maximum 72 bytes.",
    );
}
async function sendCode(purpose, email, user) {
  if (!mail.available()) fail(errors.mail, 503);
  const code = String(randomInt(1000000)).padStart(6, "0");
  const id = hash(purpose + ":" + email);
  const sentAt = new Date();
  const digest = hash(id + ":" + code);
  const values = {
    purpose,
    email,
    digest,
    attempts: 0,
    owner: user?._id,
    version: user?.sessionVersion,
    sentAt,
    expires: new Date(Date.now() + 300000),
  };
  // The unique ID and conditional write also enforce cooldown across processes.
  try {
    await Challenge.updateOne(
      { _id: id, sentAt: { $lt: new Date(Date.now() - 60000) } },
      { $set: values },
      { upsert: true },
    );
  } catch (err) {
    if (err.code === 11000) return;
    throw err;
  }
  const title = {
    signup: "Confirm your registration",
    login: "Verify your email",
    reset: "Reset your password",
  }[purpose];
  try {
    await mail.deliver({
      to: email,
      subject: "Urban Resolve · " + title,
      text:
        title +
        " with this code.\n\n" +
        code +
        "\n\nIt expires in 5 minutes. Do not share this code. If you did not request it, ignore this message.",
    });
  } catch {
    await Challenge.deleteOne({ _id: id, digest });
    fail(errors.mail, 503);
  }
}
async function verifyCode(purpose, email, code, user) {
  if (typeof code !== "string" || !/^\d{6}$/.test(code)) fail(errors.invalid);
  const id = hash(purpose + ":" + email);
  const filter = {
    _id: id,
    expires: { $gt: new Date() },
    attempts: { $lt: 5 },
  };
  if (user)
    Object.assign(filter, { owner: user._id, version: user.sessionVersion });
  const row = await Challenge.findOneAndUpdate(
    filter,
    { $inc: { attempts: 1 } },
    { returnDocument: "after" },
  );
  if (
    !row ||
    !timingSafeEqual(
      Buffer.from(row.digest),
      Buffer.from(hash(id + ":" + code)),
    )
  ) {
    await record("email.code_failed", user, { threshold: 5, subject: email });
    fail(errors.invalid);
  }
  const consumed = await Challenge.deleteOne({
    _id: id,
    digest: row.digest,
    sentAt: row.sentAt,
    expires: { $gt: new Date() },
  });
  if (!consumed.deletedCount) fail(errors.invalid);
}
module.exports = {
  Challenge,
  fail,
  errors,
  randomToken,
  hash,
  emailAddress,
  checkPassword,
  sendCode,
  verifyCode,
};
