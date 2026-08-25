require("dotenv").config();
const mongoose = require("mongoose");
const User = require("../models/user.model");

const mongoURI = process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/CaravanOfChronicle";

async function purgeOldStaff() {
  try {
    console.log("Connecting to MongoDB:", mongoURI);
    await mongoose.connect(mongoURI, {
      useNewUrlParser: true,
      useUnifiedTopology: true,
    });

    const result = await User.deleteMany({ role: "Staff" });
    console.log(`🧹 Successfully purged ${result.deletedCount} old Staff user records from database.`);
  } catch (err) {
    console.error("❌ Failed to purge old staff:", err);
  } finally {
    await mongoose.disconnect();
    console.log("👋 Database disconnected.");
  }
}

purgeOldStaff();
