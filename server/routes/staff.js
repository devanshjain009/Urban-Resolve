const express = require("express");
const router = express.Router();
const User = require("../models/user.model");
const { protect } = require("../middleware/auth");

// ✅ Get all approved Builders/Staff (filtered by city & approvalStatus)
router.get("/", protect, async (req, res) => {
  try {
    const { complaintType, city } = req.query;
    let query = {
      role: { $in: ["Builder", "Staff"] },
      approvalStatus: "APPROVED",
    };

    // City filtering
    const targetCity = city || (req.user.role === "Admin" ? req.user.city : null);
    if (targetCity && targetCity.trim() !== "") {
      query.city = new RegExp(`^${targetCity.trim()}$`, "i");
    }

    const staff = await User.find(query).select("-password");
    console.log(`👥 Approved Builders/Staff found (${staff.length}):`, query);

    res.status(200).json(staff);
  } catch (error) {
    console.error("❌ Error fetching builders:", error);
    res.status(500).json({ message: "Failed to load builders" });
  }
});

module.exports = router;
