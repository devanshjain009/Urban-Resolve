const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");

const userSchema = new mongoose.Schema(
  {
    fullName: {
      type: String,
      required: true,
      trim: true,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
    },
    password: {
      type: String,
      required: function () {
        return !this.googleId;
      },
      select: false,
      minlength: 6,
    },
    city: {
      type: String,
      trim: true,
    },
    profession: {
      type: String,
      default: null,
    },
    department: String,
    level: Number,
    ward: String,
    approvalStatus: {
      type: String,
      enum: ["PENDING", "APPROVED", "REJECTED"],
      default: "APPROVED",
    },
    role: {
      type: String,
      enum: ["User", "Staff", "Admin"],
      default: "User",
    },
    isEmailVerified: {
      type: Boolean,
      default: false,
    },

    demoAdmin: Boolean,
    googleId: { type: String, unique: true, sparse: true, select: false },
    sessionVersion: { type: Number, default: 0, select: false },
    mfaSecret: { type: String, select: false },
    lastCounter: { type: Number, select: false },
    mfaEnabled: { type: Boolean, default: false },
  },
  {
    timestamps: true,
  },
);

// Hash password before saving
userSchema.pre("save", async function () {
  if (this.password && this.isModified("password"))
    this.password = await bcrypt.hash(this.password, 12);
});
// Compare password
userSchema.methods.comparePassword = async function (candidatePassword) {
  return await bcrypt.compare(candidatePassword, this.password);
};

const User = mongoose.model("User", userSchema);
module.exports = User;
