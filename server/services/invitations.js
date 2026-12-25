const User = require("../models/user.model");
const {
  Challenge,
  fail,
  hash,
  randomToken,
  errors,
  checkPassword,
} = require("./challenges");
const mail = require("./mail");
const { record } = require("./audit");
const { membership, hasWard } = require("./cities");
const { roster } = require("./routing");

async function invite(admin, email, profile) {
  if (await User.exists({ email })) fail("Email already registered.", 409);
  const token = randomToken();
  const id = hash("invite:" + email);
  const digest = hash(token);
  try {
    await Challenge.updateOne(
      {
        _id: id,
        $or: [
          { owner: admin.id, sentAt: { $lt: new Date(Date.now() - 60000) } },
          { expires: { $lte: new Date() } },
        ],
      },
      {
        $set: {
          purpose: "invite",
          email,
          owner: admin.id,
          digest,
          invite: profile,
          sentAt: new Date(),
          expires: new Date(Date.now() + 86400000),
        },
      },
      { upsert: true },
    );
  } catch (err) {
    if (err.code === 11000)
      fail(
        "An invitation is already pending. The sender can resend after one minute.",
        409,
      );
    throw err;
  }
  const origin =
    process.env.RENDER_EXTERNAL_URL ||
    process.env.APP_ORIGIN ||
    "http://localhost:5173";
  const link = new URL("/accept-invite#" + token, origin);
  try {
    await mail.deliver({
      to: email,
      subject: "Urban Resolve · Municipal officer invitation",
      text:
        "You have been invited to join " +
        profile.city +
        " as " +
        profile.profession +
        " (" +
        profile.department +
        ").\n\nSet your password and enrol an authenticator app within 24 hours.\n" +
        link.href +
        "\n\nIf you did not expect this invitation, contact your municipality.",
    });
  } catch {
    await Challenge.deleteOne({ _id: id, digest });
    fail(errors.mail, 503);
  }
  await record("officer.invited", admin, {
    city: profile.city,
    target: id.slice(0, 12),
  });
}
async function accept({ token, password }) {
  if (typeof token !== "string" || token.length !== 43)
    fail("Invalid invitation.");
  checkPassword(password);
  const row = await Challenge.findOneAndDelete({
    purpose: "invite",
    digest: hash(token),
    expires: { $gt: new Date() },
  });
  if (!row)
    fail("Invalid or expired invitation. Ask your administrator to resend it.");
  const admin = await User.findOne({
    _id: row.owner,
    role: "Admin",
    approvalStatus: "APPROVED",
  });
  const { city, ward, department, level, fullName } = row.invite;
  const post = roster(city).find(
    (p) => p.department === department && p.level === level,
  );
  if (
    !admin || !require("./demo").ready(admin) ||
    (admin.city && admin.city !== city) ||
    !post ||
    (ward && !(await hasWard(membership(city).ulb, ward)))
  )
    fail("This assignment has changed. Request a new invitation.");
  const user = await User.create({
    city,
    ward,
    fullName,
    ...post,
    email: row.email,
    password,
    role: "Staff",
    isEmailVerified: true,
  });
  await record("officer.joined", admin, { city, target: user.id });
  return user;
}
module.exports = { invite, accept };
