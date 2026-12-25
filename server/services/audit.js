const mongoose = require("mongoose");
const { createHmac } = require("node:crypto");
const { exact } = require("./cities");
const schema = new mongoose.Schema(
  {
    action: String,
    actor: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    role: String,
    city: String,
    target: String,
    flag: Boolean,
    subject: String,
    at: { type: Date, default: Date.now, expires: 90 * 86400 },
  },
  { versionKey: false },
);
schema.index({ city: 1, at: -1 });
schema.index({ subject: 1, action: 1, at: -1 });
const Event = mongoose.model("AuditEvent", schema);
function fingerprint(value) {
  return createHmac("sha256", process.env.JWT_SECRET)
    .update("audit:" + value)
    .digest("hex");
}
async function record(
  action,
  user,
  {
    target,
    city,
    flag = false,
    subject,
    threshold,
    windowMs = 15 * 60000,
  } = {},
) {
  // Never persist request bodies, email addresses, IP addresses or complaint text.
  const event = await Event.create({
    action,
    actor: user?._id,
    role: user?.role || "System",
    city: city || user?.city,
    target,
    flag,
    subject: subject && fingerprint(subject),
  });
  if (threshold) {
    const count = await Event.countDocuments({
      action,
      subject: event.subject,
      at: { $gte: new Date(Date.now() - windowMs) },
    }).limit(threshold);
    if (count >= threshold)
      await Event.updateOne({ _id: event._id }, { $set: { flag: true } });
  }
}
async function list(req, res, next) {
  try {
    const filter = req.user.city ? { city: exact(req.user.city) } : {};
    if (req.query.flagged === "true") filter.flag = true;
    const rows = await Event.find(filter)
      .select("-subject")
      .sort({ at: -1 })
      .limit(100)
      .populate("actor", "fullName");
    res.json(rows);
  } catch (error) {
    next(error);
  }
}
async function recentFailures(action, subject) {
  return Event.countDocuments({
    action,
    subject: fingerprint(subject),
    at: { $gte: new Date(Date.now() - 900000) },
  }).limit(10);
}
module.exports = { record, list, recentFailures };
