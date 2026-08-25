const express = require("express");
const router = express.Router();
const userController = require("../controller/user");
const { protect, requireRole } = require("../middleware/auth");

// --- REGISTER USER / BUILDER ---
router.post("/register", userController.uploadCertificateMiddleware, userController.register);

// --- LOGIN USER / BUILDER / ADMIN ---
router.post("/login", userController.login);

// --- GET CURRENT USER ---
router.get("/me", protect, userController.getMe);

// --- ADMIN: BUILDER APPROVAL WORKFLOW ---
router.get("/builders/pending", protect, requireRole("Admin"), userController.getPendingBuilders);
router.patch("/builders/:id/approve", protect, requireRole("Admin"), userController.approveBuilder);
router.patch("/builders/:id/reject", protect, requireRole("Admin"), userController.rejectBuilder);

module.exports = router;
