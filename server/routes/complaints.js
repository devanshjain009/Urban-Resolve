const express = require("express");
const router = express.Router();
router.param("id", (req, res, next, id) =>
  require("mongoose").isObjectIdOrHexString(id) ? next() : res.sendStatus(400),
);
const complaintController = require("../controller/complaint");
const { protect, requireRole } = require("../middleware/auth");

// 🟢 Create new complaint (Citizen/User)
router.post(
  "/",
  protect,
  requireRole("User"),
  complaintController.uploadComplaintImage,
  complaintController.createComplaint,
);

// 🧠 Analyze image (Citizen/User)
router.post(
  "/analyze-image",
  protect,
  requireRole("User"),
  complaintController.uploadComplaintImage,
  complaintController.analyzeComplaintImageController,
);

// 🗺️ Public heatmap (no auth required)
router.get("/heatmap", complaintController.getHeatmapData);

// 📊 Complaint statistics (Admin and Staff)
router.get(
  "/stats",
  protect,
  requireRole("Admin", "Staff"),
  complaintController.getComplaintStats,
);
router.get(
  "/export",
  protect,
  requireRole("Admin"),
  complaintController.exportComplaintsToCSV,
);
// 🧾 Get all complaints (Admin/Staff/User — logic handled inside controller)
router.get("/", protect, complaintController.getComplaints);

// 🔍 Check duplicates
router.post(
  "/locate",
  protect,
  requireRole("User"),
  complaintController.previewLocation,
);
router.post(
  "/check-duplicates",
  protect,
  requireRole("User"),
  complaintController.checkDuplicates,
);

// ➕ Support a complaint
router.post(
  "/:id/support",
  protect,
  requireRole("User"),
  complaintController.supportComplaint,
);

// 📋 Get single complaint by ID
const feed = require("../controller/feed");
router.get("/feed", protect, requireRole("User"), feed.list);
router.post("/:id/comments", protect, requireRole("User"), feed.comment);
router.get("/:id", protect, complaintController.getComplaintById);

// 👷 Assign complaint to staff (Admin only)
router.patch(
  "/:id/assign",
  protect,
  requireRole("Admin"),
  complaintController.assignComplaint,
);

// 🔄 Update complaint status (Staff or Admin)
router.patch(
  "/:id/status",
  protect,
  requireRole("Admin", "Staff"),
  complaintController.updateComplaintStatus,
);

// 🛠️ Update full complaint (Admin only)
router.patch(
  "/:id",
  protect,
  requireRole("Admin"),
  complaintController.updateComplaint,
);

// ❌ Delete complaint (Admin only)
router.delete(
  "/:id",
  protect,
  requireRole("Admin"),
  complaintController.deleteComplaint,
);

router.patch(
  "/:id/verify",
  protect,
  requireRole("User"),
  complaintController.verify,
);
module.exports = router;
