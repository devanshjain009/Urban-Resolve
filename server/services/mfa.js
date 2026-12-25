const crypto = require("node:crypto");
const { TOTP, Secret } = require("otpauth");
const QRCode = require("qrcode");
const User = require("../models/user.model");
const { Challenge, fail, randomToken, hash } = require("./challenges");
const { record, recentFailures } = require("./audit");

function key() {
  const key = Buffer.from(process.env.MFA_KEY || "", "base64");
  if (key.length === 32) return key;
  if (
    process.env.NODE_ENV === "production" ||
    process.env.RENDER ||
    process.env.MFA_KEY
  )
    throw Error("Configure MFA_KEY with 32 random bytes in base64.");
  return crypto.hkdfSync(
    "sha256",
    process.env.JWT_SECRET,
    "",
    "urban-resolve/totp",
    32,
  );
}
function seal(secret, id) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(Buffer.from(id));
  return Buffer.concat([
    iv,
    cipher.update(secret, "ascii"),
    cipher.final(),
    cipher.getAuthTag(),
  ]).toString("base64");
}
function open(value, id) {
  const bytes = Buffer.from(value, "base64");
  const cipher = crypto.createDecipheriv(
    "aes-256-gcm",
    key(),
    bytes.subarray(0, 12),
  );
  cipher.setAAD(Buffer.from(id));
  cipher.setAuthTag(bytes.subarray(-16));
  return Buffer.concat([
    cipher.update(bytes.subarray(12, -16)),
    cipher.final(),
  ]).toString("ascii");
}
const generator = (email, secret) =>
  new TOTP({
    issuer: "Urban Resolve",
    label: email,
    secret,
    period: 30,
    digits: 6,
  });

async function begin(user) {
  const ticket = randomToken();
  const data = { step: "mfa", ticket };
  let secret;
  if (!user.mfaEnabled) {
    const raw = new Secret({ size: 20 }).base32;
    secret = seal(raw, user.id);
    data.setupKey = raw;
    data.qr = await QRCode.toDataURL(generator(user.email, raw).toString(), {
      width: 220,
    });
  }
  await Challenge.create({
    _id: hash(ticket),
    purpose: "mfa",
    owner: user.id,
    version: user.sessionVersion,
    secret,
    attempts: 0,
    expires: new Date(Date.now() + 300000),
  });
  return data;
}
async function complete({ ticket, code }) {
  const error =
    "Invalid or expired code. Try a fresh authenticator code or sign in again.";
  if (
    typeof ticket !== "string" ||
    typeof code !== "string" ||
    !/^\d{6}$/.test(code)
  )
    fail(error);
  const row = await Challenge.findOneAndUpdate(
    {
      _id: hash(ticket),
      purpose: "mfa",
      expires: { $gt: new Date() },
      attempts: { $lt: 5 },
    },
    { $inc: { attempts: 1 } },
    { returnDocument: "after" },
  );
  if (!row) fail(error);
  const filter = {
    _id: row.owner,
    role: { $in: ["Admin", "Staff"] },
    approvalStatus: "APPROVED",
    isEmailVerified: true,
    sessionVersion: row.version || { $in: [0, null] },
    mfaEnabled: row.secret ? { $ne: true } : true,
  };
  const user = await User.findOne(filter).select("+mfaSecret");
  if (!user) fail(error);
  if ((await recentFailures("mfa.failed", user.id)) >= 10)
    fail("Too many attempts. Try again in 15 minutes.", 429);
  const timestamp = Date.now();
  const delta = generator(
    user.email,
    open(row.secret || user.mfaSecret, user.id),
  ).validate({ token: code, timestamp, window: 1 });
  if (delta === null) {
    await record("mfa.failed", user, { subject: user.id, threshold: 3 });
    fail(error);
  }
  const counter = Math.floor(timestamp / 30000) + delta;
  if (
    !(await Challenge.deleteOne({ _id: row._id, expires: { $gt: new Date() } }))
      .deletedCount
  )
    fail(error);
  const updated = await User.findOneAndUpdate(
    {
      ...filter,
      $or: [{ lastCounter: null }, { lastCounter: { $lt: counter } }],
    },
    {
      $set: {
        lastCounter: counter,
        ...(row.secret ? { mfaEnabled: true, mfaSecret: row.secret } : {}),
      },
    },
    { returnDocument: "after" },
  ).select("+sessionVersion");
  if (!updated) fail(error);
  if (row.secret) await record("mfa.enrolled", updated);
  return updated;
}
module.exports = { key, begin, complete };
