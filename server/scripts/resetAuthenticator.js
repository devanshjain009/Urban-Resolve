// Run only after the municipality has verified the officer through an independent channel.
require("dotenv").config();
const mongoose = require("mongoose");
const User = require("../models/user.model");
const { emailAddress } = require("../services/challenges");
const { record } = require("../services/audit");

async function run() {
  const [, , email, city, reference] = process.argv;
  if (!city || !reference || !/^[\w-]{3,64}$/.test(reference))
    throw Error(
      "Supply the officer email, exact city and approved recovery ticket reference.",
    );
  const address = emailAddress(email);
  await mongoose.connect(process.env.MONGODB_URI);
  const user = await User.findOneAndUpdate(
    {
      email: address,
      city,
      role: { $in: ["Staff", "Admin"] },
      mfaEnabled: true,
      approvalStatus: "APPROVED",
    },
    {
      $inc: { sessionVersion: 1 },
      $unset: { mfaSecret: 1, lastCounter: 1 },
      $set: { mfaEnabled: false },
    },
    { returnDocument: "after" },
  );
  if (!user) throw Error("No matching enrolled municipal account.");
  await record("mfa.recovery", user, { target: reference, flag: true });
  console.log(
    "Re-enrolment required. Sign in with the password, verify the email and set up the authenticator.",
  );
}
run()
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
