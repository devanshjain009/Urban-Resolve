const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const userSchema = new mongoose.Schema({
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
    required: true,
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
  // --- Builder / Contractor Specific Fields ---
  companyName: {
    type: String,
    trim: true,
  },
  certificate: {
    type: String, // URL / File path to certificate document
  },
  experienceYears: {
    type: Number,
    default: 0,
  },
  categories: {
    type: [String],
    default: [],
  },
  contactPhone: {
    type: String,
    trim: true,
  },
  approvalStatus: {
    type: String,
    enum: ['PENDING', 'APPROVED', 'REJECTED'],
    default: 'APPROVED',
  },
  role: {
    type: String,
    enum: ['User', 'Builder', 'Staff', 'Admin'],
    default: 'User',
  },
  isEmailVerified: {
    type: Boolean,
    default: true,
  },
  emailVerificationToken: String,
  emailVerificationExpires: Date,
  passwordResetToken: String,
  passwordResetExpires: Date,
}, {
  timestamps: true,
});

// Hash password before saving
userSchema.pre('save', async function (next) {
  if (!this.isModified('password')) return next();

  try {
    const salt = await bcrypt.genSalt(10);
    this.password = await bcrypt.hash(this.password, salt);
    next();
  } catch (error) {
    next(error);
  }
});

// Compare password
userSchema.methods.comparePassword = async function (candidatePassword) {
  return await bcrypt.compare(candidatePassword, this.password);
};

// Generate JWT (includes role, city, profession, approvalStatus)
userSchema.methods.generateAuthToken = function () {
  return jwt.sign(
    {
      id: this._id,
      email: this.email,
      role: this.role,
      city: this.city || null,
      profession: this.profession || null,
      companyName: this.companyName || null,
      approvalStatus: this.approvalStatus || 'APPROVED',
    },
    process.env.JWT_SECRET || 'your_jwt_secret',
    { expiresIn: '1d' }
  );
};

const User = mongoose.model('User', userSchema);
module.exports = User;
