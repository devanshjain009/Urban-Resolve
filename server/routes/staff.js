// Mounted behind protect and requireRole("Admin").
const router = require("express").Router();
const User = require("../models/user.model");
const { membership, exact } = require("../services/cities");
const { roster } = require("../services/routing");
router.get("/", async (req, res, next) => {
  try {
    const city = req.user.city || req.query.city;
    const staff = await User.find({
      role: "Staff",
      approvalStatus: "APPROVED",
      isEmailVerified: true,
      mfaEnabled: true,
      level: { $exists: true },
      ...(city ? { city: exact(city) } : {}),
    })
      .select("fullName profession department city ward level")
      .sort({ department: 1, level: 1 });
    res.json(staff);
  } catch (err) {
    next(err);
  }
});
router.get("/posts", (req, res) =>
  res.json(roster(req.user.city || req.query.city || "default")),
);
router.post("/", async (req, res, next) => {
  try {
    const { fullName, email, department, level, ward, city } = req.body || {};
    const home = membership(req.user.city || city);
    const post =
      home &&
      roster(home.city).find(
        (p) => p.department === department && p.level === level,
      );
    if (
      !post ||
      ![fullName, email].every(
        (v) => typeof v === "string" && v.trim() && v.length <= 160,
      ) ||
      !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim()) ||
      req.body.password !== undefined ||
      (ward &&
        (typeof ward !== "string" ||
          ward.length > 100 ||
          !home.ulb ||
          department === "Executive"))
    )
      return res
        .status(400)
        .json({ message: "Check account, municipality, post and ward." });
    if (
      ward &&
      !(await require("../services/cities").hasWard(home.ulb, ward.trim()))
    )
      return res
        .status(400)
        .json({ message: "Ward code is outside this municipality." });
    const { invite } = require("../services/invitations");
    const { emailAddress } = require("../services/challenges");
    await invite(req.user, emailAddress(email), {
      fullName: fullName.trim(),
      city: home.city,
      ward: ward ? ward.trim() : undefined,
      ...post,
    });
    res.status(202).json({
      message:
        "Invitation sent. The officer will appear after authenticator setup.",
    });
  } catch (err) {
    if (err.publicStatus)
      return res.status(err.publicStatus).json({ message: err.message });
    next(err);
  }
});
module.exports = router;
