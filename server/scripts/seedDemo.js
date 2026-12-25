require("dotenv").config();
const mongoose = require("mongoose");
const User = require("../models/user.model");
const demo = require("../services/demo");
async function seed() {
  if (!demo.local()) throw Error("Local development only");
  await mongoose.connect(process.env.MONGODB_URI);
  await User.init();
  const existing = await User.findOne({email: demo.email});
  if (existing?.demoAdmin) return;
  if (existing) throw Error("Address already in use");
  await User.create({
    email: demo.email, password: "DemoAdmin123!", role: "Admin",
    city: "Indore", fullName: "Demo Administrator", demoAdmin: true
  });
  console.log("Demo admin created");
}
seed().catch(err => { console.error(err.message); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
