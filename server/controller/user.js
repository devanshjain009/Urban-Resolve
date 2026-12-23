const { upload, saveWithFile } = require("../middleware/files");
const { signIn } = require("../middleware/auth");
const User = require("../models/user.model");
const generateToken = require("../utils/generateToken");

exports.uploadCertificateMiddleware = upload("certificate");
// REGISTER USER OR BUILDER
exports.register = async (req, res) => {
  try {
    let {
      fullName,
      email,
      password,
      role,
      city,
      profession,
      companyName,
      experienceYears,
      categories,
      contactPhone,
    } = req.body;

    if (!["User", "Builder"].includes(role))
      return res.status(403).json({ message: "Choose citizen or builder." });
    if (
      ![fullName, email, password, city].every(
        (v) => typeof v === "string" && v.trim() && v.length <= 160,
      ) ||
      Buffer.byteLength(password) > 72 ||
      !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())
    )
      return res
        .status(400)
        .json({ message: "Check your name, email, city and password." });
    email = email.trim().toLowerCase();
    if ((role === "Builder") !== Boolean(req.file))
      return res
        .status(400)
        .json({ message: "A certificate is required for builders only." });
    // ✅ Password strength check
    const passwordRegex =
      /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&]).{8,}$/;
    if (!passwordRegex.test(password)) {
      return res.status(400).json({
        message:
          "Password is not strong enough. It must be at least 8 characters long and include at least one uppercase letter, one lowercase letter, one number, and one special character.",
      });
    }

    const finalRole = role;
    const approvalStatus = role === "Builder" ? "PENDING" : "APPROVED";
    if (typeof categories === "string") {
      try {
        categories = JSON.parse(categories);
      } catch (e) {
        categories = [categories];
      }
    }

    // ✅ Check if user exists
    const existingUser = await User.findOne({
      email: email.trim().toLowerCase(),
    });
    if (existingUser) {
      return res
        .status(400)
        .json({ message: "User with this email already exists" });
    }

    // ✅ Create user
    const user = new User({
      fullName,
      email,
      password,
      role: finalRole,
      city: city?.trim() || "Unknown",
      profession: profession || null,
      companyName: companyName || fullName,
      experienceYears: Number(experienceYears) || 0,
      categories: Array.isArray(categories) ? categories : [],
      contactPhone: contactPhone || "",

      approvalStatus,
      isEmailVerified: false,
    });

    await saveWithFile(user, req.file, "certificates");

    if (finalRole === "Builder") {
      return res.status(201).json({
        success: true,
        message:
          "Builder registration submitted successfully! Your account is pending Admin verification.",
        approvalStatus: "PENDING",
        user: {
          id: user._id,
          fullName: user.fullName,
          email: user.email,
          role: user.role,
          companyName: user.companyName,
          approvalStatus: user.approvalStatus,
        },
      });
    }

    signIn(res, generateToken(user._id));

    res.status(201).json({
      success: true,
      message: "Registration successful.",

      user: {
        id: user._id,
        fullName: user.fullName,
        email: user.email,
        role: user.role,
        city: user.city,
      },
    });
  } catch (error) {
    res.status(500).json({ message: "Server error during registration" });
  }
};

// LOGIN USER
exports.login = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (
      typeof email !== "string" ||
      typeof password !== "string" ||
      !password ||
      Buffer.byteLength(password) > 72
    ) {
      return res
        .status(400)
        .json({ message: "Please provide email and password" });
    }

    const user = await User.findOne({ email: email.trim().toLowerCase() });
    if (!user) {
      return res.status(400).json({ message: "Invalid credentials" });
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(400).json({ message: "Invalid credentials" });
    }

    // ✅ Builder verification status check
    if (user.role === "Builder" && user.approvalStatus !== "APPROVED") {
      const msg =
        user.approvalStatus === "REJECTED"
          ? "Your Builder registration application was rejected by the Admin."
          : "Your Builder account is pending Admin verification and approval.";

      return res
        .status(403)
        .json({ message: msg, approvalStatus: user.approvalStatus });
    }

    signIn(res, generateToken(user._id));

    res.status(200).json({
      user: {
        id: user._id,
        fullName: user.fullName,
        email: user.email,
        role: user.role,
        city: user.city,
        companyName: user.companyName,
        approvalStatus: user.approvalStatus,
      },
    });
  } catch (error) {
    res.status(500).json({ message: "Server error during login" });
  }
};

// GET CURRENT USER PROFILE
exports.getMe = async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select("-password");
    if (!user) return res.status(404).json({ message: "User not found" });
    res.status(200).json(user);
  } catch (error) {
    res.status(500).json({ message: "Server error fetching user profile" });
  }
};

// --- ADMIN: GET PENDING BUILDERS ---
exports.getPendingBuilders = async (req, res) => {
  try {
    const builders = await User.find({
      role: "Builder",
      approvalStatus: "PENDING",
    }).select("-password");
    res.status(200).json({ builders });
  } catch (error) {
    res.status(500).json({ message: "Failed to fetch pending builders" });
  }
};

// --- ADMIN: APPROVE BUILDER ---
exports.approveBuilder = async (req, res) => {
  try {
    const { id } = req.params;
    const builder = await User.findById(id).select("-password");
    if (!builder || builder.role !== "Builder") {
      return res.status(404).json({ message: "Builder not found" });
    }

    builder.approvalStatus = "APPROVED";
    await builder.save();

    res
      .status(200)
      .json({
        message: `Builder "${builder.companyName || builder.fullName}" approved successfully.`,
        builder,
      });
  } catch (error) {
    res.status(500).json({ message: "Failed to approve builder" });
  }
};

// --- ADMIN: REJECT BUILDER ---
exports.rejectBuilder = async (req, res) => {
  try {
    const { id } = req.params;
    const builder = await User.findById(id).select("-password");
    if (!builder || builder.role !== "Builder") {
      return res.status(404).json({ message: "Builder not found" });
    }

    builder.approvalStatus = "REJECTED";
    await builder.save();
    req.io?.in(builder.id).disconnectSockets(true);
    res
      .status(200)
      .json({
        message: `Builder "${builder.companyName || builder.fullName}" rejected.`,
        builder,
      });
  } catch (error) {
    res.status(500).json({ message: "Failed to reject builder" });
  }
};
