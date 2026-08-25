const crypto = require('crypto');
const bcrypt = require("bcryptjs");
const path = require("path");
const fs = require("fs");
const multer = require("multer");
const User = require("../models/user.model");
const generateToken = require("../utils/generateToken");

// Multer setup for certificate upload
const certificateStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadDir = path.join(__dirname, "../uploads/certificates");
    if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
    cb(null, uniqueSuffix + path.extname(file.originalname));
  },
});

const uploadCert = multer({ storage: certificateStorage });
exports.uploadCertificateMiddleware = uploadCert.single("certificate");

// REGISTER USER OR BUILDER
exports.register = async (req, res) => {
  try {
    console.log("🟢 Register route hit with body:", req.body);
    let { fullName, email, password, role, city, profession, companyName, experienceYears, categories, contactPhone, adminCode } = req.body;

    if (!fullName || !email || !password || !role) {
      console.warn("⚠️ Register failed: Missing required fields");
      return res.status(400).json({ message: "Missing required fields." });
    }

    // ✅ Password strength check
    const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/;
    if (!passwordRegex.test(password)) {
      console.warn("⚠️ Register failed: Password not strong enough");
      return res.status(400).json({
        message: 'Password is not strong enough. It must be at least 8 characters long and include at least one uppercase letter, one lowercase letter, one number, and one special character.',
      });
    }

    // ✅ Admin code check
    if (role === "Admin") {
      const ADMIN_SECRET = process.env.ADMIN_CODE || "letmein123";
      if (adminCode !== ADMIN_SECRET) {
        console.warn("⚠️ Register failed: Invalid admin code");
        return res.status(400).json({ message: "Invalid admin code." });
      }
    }

    // ✅ Normalize inputs
    const isBuilder = role === "Builder" || role === "Staff";
    const finalRole = isBuilder ? "Builder" : (role === "Admin" ? "Admin" : "User");
    const approvalStatus = finalRole === "Builder" ? "PENDING" : "APPROVED";

    if (typeof categories === 'string') {
      try {
        categories = JSON.parse(categories);
      } catch (e) {
        categories = [categories];
      }
    }

    let certificatePath = null;
    if (req.file) {
      certificatePath = `/uploads/certificates/${req.file.filename}`;
    } else if (req.body.certificate) {
      certificatePath = req.body.certificate;
    }

    // ✅ Check if user exists
    const existingUser = await User.findOne({ email: email.toLowerCase() });
    if (existingUser) {
      console.warn(`⚠️ Register failed: User with email ${email} already exists`);
      return res.status(400).json({ message: "User with this email already exists" });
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
      certificate: certificatePath,
      approvalStatus,
      isEmailVerified: true,
    });

    await user.save();

    if (finalRole === "Builder") {
      console.log(`⏳ Builder registration pending Admin approval: ${email}`);
      return res.status(201).json({
        success: true,
        message: "Builder registration submitted successfully! Your account is pending Admin verification.",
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

    const token = generateToken(user._id);

    console.log(`✅ Registration successful for: ${email}`);
    res.status(201).json({
      success: true,
      message: "Registration successful.",
      token,
      user: {
        id: user._id,
        fullName: user.fullName,
        email: user.email,
        role: user.role,
        city: user.city,
      },
    });
  } catch (error) {
    console.error("Register error:", error);
    res.status(500).json({ message: "Server error during registration" });
  }
};

// LOGIN USER
exports.login = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      console.warn("⚠️ Login failed: Missing email or password");
      return res.status(400).json({ message: "Please provide email and password" });
    }

    const user = await User.findOne({ email: email.toLowerCase() });
    if (!user) {
      console.warn(`⚠️ Login failed: User ${email} not found`);
      return res.status(400).json({ message: "Invalid credentials" });
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      console.warn(`⚠️ Login failed: Password mismatch for ${email}`);
      return res.status(400).json({ message: "Invalid credentials" });
    }

    // ✅ Builder verification status check
    if (user.role === "Builder" && user.approvalStatus !== "APPROVED") {
      const msg = user.approvalStatus === "REJECTED"
        ? "Your Builder registration application was rejected by the Admin."
        : "Your Builder account is pending Admin verification and approval.";
      console.warn(`⚠️ Login blocked: Builder ${email} is ${user.approvalStatus}`);
      return res.status(403).json({ message: msg, approvalStatus: user.approvalStatus });
    }

    const token = generateToken(user._id);

    res.status(200).json({
      token,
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
    console.error("Login error:", error);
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
    console.error("GetMe error:", error);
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
    console.error("Error fetching pending builders:", error);
    res.status(500).json({ message: "Failed to fetch pending builders" });
  }
};

// --- ADMIN: APPROVE BUILDER ---
exports.approveBuilder = async (req, res) => {
  try {
    const { id } = req.params;
    const builder = await User.findById(id);
    if (!builder || builder.role !== "Builder") {
      return res.status(404).json({ message: "Builder not found" });
    }

    builder.approvalStatus = "APPROVED";
    await builder.save();

    console.log(`✅ Admin approved builder: ${builder.email} (${builder.companyName})`);
    res.status(200).json({ message: `Builder "${builder.companyName || builder.fullName}" approved successfully.`, builder });
  } catch (error) {
    console.error("Error approving builder:", error);
    res.status(500).json({ message: "Failed to approve builder" });
  }
};

// --- ADMIN: REJECT BUILDER ---
exports.rejectBuilder = async (req, res) => {
  try {
    const { id } = req.params;
    const builder = await User.findById(id);
    if (!builder || builder.role !== "Builder") {
      return res.status(404).json({ message: "Builder not found" });
    }

    builder.approvalStatus = "REJECTED";
    await builder.save();

    console.log(`❌ Admin rejected builder: ${builder.email} (${builder.companyName})`);
    res.status(200).json({ message: `Builder "${builder.companyName || builder.fullName}" rejected.`, builder });
  } catch (error) {
    console.error("Error rejecting builder:", error);
    res.status(500).json({ message: "Failed to reject builder" });
  }
};
