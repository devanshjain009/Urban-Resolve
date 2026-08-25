const express = require("express");
const router = express.Router();
const userController = require("../controller/user");
const { protect } = require("../middleware/auth");

router.post("/register", userController.register);
router.post("/login", userController.login);
router.get("/me", protect, userController.getMe);

module.exports = router;
