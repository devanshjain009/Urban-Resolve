// Run only from a trusted operator terminal with the intended database configured.
require("dotenv").config();
const mongoose = require("mongoose");
const User = require("../models/user.model");
const { membership, loadCities } = require("../services/cities");
async function run() {
  const [, , city, email, fullName] = process.argv;
  const password = process.env.URBAN_ADMIN_PASSWORD;
  const { checkPassword, emailAddress } = require("../services/challenges");
  emailAddress(email);
  checkPassword(password);
  if (!fullName?.trim())
    throw Error(
      "Supply city, email and full name. Set URBAN_ADMIN_PASSWORD to a unique password of 12 or more characters (maximum 72 bytes).",
    );
  await mongoose.connect(process.env.MONGODB_URI);
  await loadCities();
  const home = membership(city);
  if (!home) throw Error("Unknown municipality");
  await User.init();
  const admin = await User.create({
    fullName,
    email,
    city: home.city,
    password,
    role: "Admin",
  });
  await require("../services/audit").record("admin.created", null, {
    city: home.city,
    target: admin.id,
  });
  console.log("Created a municipal administrator for", home.city);
}
run()
  .catch((err) => {
    console.error(
      err.code === 11000
        ? "Email already registered. Existing accounts are never promoted."
        : err.message,
    );
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
