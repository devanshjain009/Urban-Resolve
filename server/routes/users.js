const express = require("express");
const router = express.Router();
const userController = require("../controller/user");
const { protect, requireRole } = require("../middleware/auth");

router.post("/register", userController.uploadCertificateMiddleware, userController.register);
router.post("/login", userController.login);
router.get("/me", protect, userController.getMe);

// Builder approval routes
router.get("/builders/pending", protect, requireRole("Admin"), userController.getPendingBuilders);
router.patch("/builders/:id/approve", protect, requireRole("Admin"), userController.approveBuilder);
router.patch("/builders/:id/reject", protect, requireRole("Admin"), userController.rejectBuilder);

module.exports = router;
