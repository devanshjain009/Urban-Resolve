const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const request = require("supertest");
const { randomUUID } = require("node:crypto");
const { TOTP } = require("otpauth");
const { OAuth2Client } = require("google-auth-library");
process.env.JWT_SECRET = randomUUID();
process.env.NODE_ENV = "test";
process.env.GOOGLE_CLIENT_ID = "test-client";
delete process.env.RENDER;
const frontend = "https://urban.example.invalid";
process.env.APP_ORIGIN = frontend + "/";
process.env.RENDER_EXTERNAL_URL = "https://api.example.invalid";
const { app, io } = require("../server");
const User = require("../models/user.model");
const { Complaint } = require("../models/Complaint");
const { Challenge } = require("../services/challenges");
const mail = require("../services/mail");
const mailboxes = new Map();
mail.available = () => true;
mail.deliver = async ({ to, text }) => {
  mailboxes.set(to, text);
};
const otp = (email) => mailboxes.get(email).split("\n")[2];
const account = {
  email: "person@example.invalid",
  fullName: "Resident",
  city: "Pune",
  password: randomUUID() + "Aa1!",
};
const base = "/api/auth/";
const post = (path, data, agent = request(app)) =>
  agent.post(base + path).send(data);
const citizen = request.agent(app);
test.before(async () => {
  await mongoose.connect(
    "mongodb://127.0.0.1:27137/urban_security_" +
      randomUUID().replaceAll("-", ""),
    { serverSelectionTimeoutMS: 3000 },
  );
  await Promise.all([User.init(), Challenge.init(), Complaint.init()]);
});
test.after(async () => {
  if (mongoose.connection.readyState === 1)
    await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  io.close();
});
test("split hosting redirects pages only and accepts writes from the configured frontend", async () => {
  await request(app)
    .get("/")
    .expect(308)
    .expect("Cache-Control", "private, max-age=2592000")
    .expect("Location", frontend + "/");
  await request(app)
    .get("/login?next=reports")
    .expect(302)
    .expect("Cache-Control", "no-store")
    .expect("Location", frontend + "/login?next=reports");
  await request(app).get("/api/health").expect(200);
  await request(app).get("/api/missing").expect(404);
  await request(app).get("/uploads/complaints/private").expect(401);
  await request(app)
    .post(base + "logout")
    .set("Origin", frontend)
    .set("Sec-Fetch-Site", "same-origin")
    .expect(204);
  await request(app)
    .post(base + "logout")
    .set("Origin", process.env.RENDER_EXTERNAL_URL)
    .expect(403);
  await request(app)
    .post(base + "logout")
    .set("Sec-Fetch-Site", "cross-site")
    .expect(403);
});
test("unverified accounts cannot access sessions, five guesses exhaust a code and expiry is immediate", async () => {
  const data = { ...account, email: "wait@example.invalid" };
  const start = await post("register", data, citizen).expect(202);
  assert.ok(!start.headers["set-cookie"]);
  assert.equal(await User.countDocuments({ email: data.email }), 0);
  const code = otp(data.email);
  assert.ok(!start.text.includes(code));
  const row = await Challenge.findOne({ email: data.email });
  assert.notEqual(row.digest, code);
  await post("register", data).expect(202);
  assert.equal(otp(data.email), code);
  for (let i = 0; i < 5; i++)
    await post("register", {
      ...data,
      code: code === "123456" ? "000000" : "123456",
    }).expect(400);
  await post("register", { ...data, code }).expect(400);
  await Challenge.updateOne(
    { _id: row._id },
    { $set: { attempts: 0, expires: new Date(0) } },
  );
  await post("register", { ...data, code }).expect(400);
  await citizen.get(base + "me").expect(401);
});
test("existing residents must confirm their inbox, reset invalidates current sessions and codes cannot be reused", async () => {
  await User.create(account);
  const login = await post("login", account, citizen).expect(202);
  assert.equal(login.body.step, "login-code");
  await citizen.get("/api/complaints/feed").expect(401);
  await post("login", { ...account, code: otp(account.email) }, citizen).expect(
    200,
  );
  await citizen.get(base + "me").expect(200);
  await citizen.get("/api/audit").expect(403);
  mailboxes.delete(account.email);
  const unknown = await post("forgot-password", {
    email: "nobody@example.invalid",
  }).expect(202);
  const known = await post("forgot-password", { email: account.email }).expect(
    202,
  );
  assert.deepEqual(unknown.body, known.body);
  for (let i = 0; i < 50 && !mailboxes.has(account.email); i++)
    await new Promise((r) => setTimeout(r, 10));
  const change = {
    email: account.email,
    password: randomUUID() + "Bb2@",
    code: otp(account.email),
  };
  await post("reset-password", change).expect(200);
  await citizen.get(base + "me").expect(401);
  await post("reset-password", change).expect(400);
  await post("login", account).expect(400);
  await post("login", change).expect(200);
});
test("Google sign-in checks nonce, verified identity, unique account and home city", async (t) => {
  const agent = request.agent(app);
  const {
    body: { google },
  } = await agent.get(base + "options").expect(200);
  const payload = {
    email: "google@gmail.com",
    sub: "test-sub",
    name: "Test Resident",
    email_verified: true,
    nonce: "other",
  };
  t.mock.method(OAuth2Client.prototype, "verifyIdToken", async (opts) => {
    assert.equal(opts.audience, "test-client");
    return { getPayload: () => payload };
  });
  const args = { credential: "provider-credential" };
  await post("google", args, agent).expect(400);
  payload.nonce = google.nonce;
  payload.email_verified = false;
  await post("google", args, agent).expect(400);
  payload.email_verified = true;
  payload.email = account.email;
  payload.hd = "example.invalid";
  await post("google", args, agent).expect(409);
  payload.email = "google@gmail.com";
  const first = await post("google", args, agent).expect(202);
  assert.equal(first.body.step, "google-city");
  await post(
    "google",
    { ...args, fullName: "Citizen", city: "Pune", role: "Admin" },
    agent,
  ).expect(403);
  const complete = await post(
    "google",
    { ...args, fullName: "Citizen", city: "Pune" },
    agent,
  ).expect(201);
  assert.equal(complete.body.user.role, "User");
  assert.equal(complete.body.user.isEmailVerified, true);
  await agent.get(base + "me").expect(200);
  await post("google", args, agent).expect(400);
  payload.nonce = (await agent.get(base + "options")).body.google.nonce;
  await post("google", args, agent).expect(200);
});
async function setup(account, agent) {
  await User.create(account);
  await post("login", account, agent).expect(202);
  const setup = await post(
    "login",
    { ...account, code: otp(account.email) },
    agent,
  ).expect(202);
  assert.ok(setup.body.qr.startsWith("data:image/png"));
  const generator = new TOTP({ secret: setup.body.setupKey });
  const code = generator.generate();
  await agent.get(base + "me").expect(401);
  const data = { ticket: setup.body.ticket, code };
  const confirmed = await post("mfa", data, agent).expect(200);
  assert.doesNotMatch(
    confirmed.text,
    /mfaSecret|lastCounter|sessionVersion|password|setupKey/,
  );
  return { generator, data, user: confirmed.body.user };
}
test("officer MFA, replay protection and live department, city, ward and level checks", async () => {
  const officer = {
    ...account,
    email: "officer@example.invalid",
    role: "Staff",
    department: "Roads",
    ward: "7",
    level: 0,
  };
  const agent = request.agent(app);
  const { generator, data, user } = await setup(officer, agent);
  await post("mfa", data).expect(400);
  const again = await post("login", officer).expect(202);
  assert.ok(!again.body.setupKey);
  await post("mfa", { ticket: again.body.ticket, code: data.code }).expect(400);
  const fresh = await post("login", officer).expect(202);
  await post("mfa", {
    ticket: fresh.body.ticket,
    code: generator.generate({ timestamp: Date.now() + 30000 }),
  }).expect(200);
  const row = await Complaint.create({
    title: "Road",
    description: "Report",
    type: "Potholes",
    department: "Roads",
    location: {
      city: "Pune",
      ward: "7",
      coordinates: { type: "Point", coordinates: [73, 18] },
    },
    assignedTo: user.id,
  });
  const path = "/api/complaints/" + row.id;
  await agent.get(path).expect(200);
  for (const [key, value] of Object.entries({
    city: "Delhi",
    ward: "8",
    level: 1,
    department: "Water",
  })) {
    await User.updateOne({ _id: user.id }, { $set: { [key]: value } });
    await agent.get(path).expect(404);
    await agent
      .patch(path + "/status")
      .send({ status: "COMPLETED" })
      .expect(404);
    assert.equal((await agent.get("/api/complaints")).body.totalComplaints, 0);
    await User.updateOne({ _id: user.id }, { $set: { [key]: officer[key] } });
  }
  await agent.get(path).expect(200);
});
test("admin sees only local events, repeated login failures flagged, expired invite rejected", async () => {
  const admin = request.agent(app);
  await setup(
    { ...account, role: "Admin", email: "admin@example.invalid" },
    admin,
  );
  const invite = {
    fullName: "Officer",
    email: "new@example.invalid",
    department: "Roads",
    level: 0,
  };
  await admin.post("/api/staff").send(invite).expect(202);
  assert.ok(mailboxes.get(invite.email).includes(frontend + "/accept-invite#"));
  const token = mailboxes.get(invite.email).split("#")[1].split("\n")[0];
  await Challenge.updateOne(
    { email: invite.email },
    { $set: { expires: new Date(0) } },
  );
  await post("accept-invite", { token, password: account.password }).expect(
    400,
  );
  await require("../services/audit").record("private.event", null, {
    city: "Surat",
    flag: true,
  });
  for (let i = 0; i < 5; i++) await post("login", account).expect(400);
  const log = await admin.get("/api/audit?flagged=true").expect(200);
  assert.ok(log.body.some((e) => e.action === "login.failed" && e.flag));
  assert.ok(log.body.every((e) => e.city === "Pune" && e.flag));
  assert.doesNotMatch(log.text, /subject|@example|password|private.event/);
});

test("resending replaces an older code, and concurrent confirmations create one account", async () => {
  const data = { ...account, email: "resend@example.invalid" };
  await post("register", data).expect(202);
  const original = otp(data.email);
  await Challenge.updateOne(
    { email: data.email },
    { $set: { sentAt: new Date(Date.now() - 61000) } },
  );
  await post("register", data).expect(202);
  const code = otp(data.email);
  if (code !== original)
    await post("register", { ...data, code: original }).expect(400);
  const result = await Promise.all([
    post("register", { ...data, code }),
    post("register", { ...data, code }),
  ]);
  assert.deepEqual(result.map((r) => r.status).sort(), [201, 400]);
  assert.equal(await User.countDocuments({ email: data.email }), 1);
});
test("SMTP errors fail closed, and local mailbox is disabled in production", async (t) => {
  const data = { ...account, email: "transport@example.invalid" };
  t.mock.method(mail, "deliver", async () => {
    throw Error("provider error");
  });
  const failure = await post("register", data).expect(503);
  assert.doesNotMatch(failure.text, /provider error/);
  assert.equal(await Challenge.exists({ email: data.email }), null);
  assert.equal(await User.exists({ email: data.email }), null);
  const old = process.env.MAIL_MODE;
  try {
    process.env.NODE_ENV = "production";
    process.env.MAIL_MODE = "file";
    assert.equal(mail.localMailbox(), false);
  } finally {
    process.env.NODE_ENV = "test";
    if (old) process.env.MAIL_MODE = old;
    else delete process.env.MAIL_MODE;
  }
});
test("rapid voting produces a review flag and does not expose the resident email", async () => {
  const data = {
    ...account,
    email: "votes@example.invalid",
    isEmailVerified: true,
  };
  const voter = await User.create(data);
  const session = request.agent(app);
  await post("login", data, session).expect(200);
  for (let index = 0; index < 10; index++) {
    const row = await Complaint.create({
      title: "Issue",
      description: "Public",
      visibility: "PUBLIC",
      location: {
        city: "Pune",
        cityKey: "manual:pune",
        coordinates: { type: "Point", coordinates: [73, 18] },
      },
    });
    await session.post("/api/complaints/" + row.id + "/support").expect(200);
  }
  const log = await mongoose
    .model("AuditEvent")
    .find({ actor: voter.id, action: "vote.added", flag: true });
  assert.equal(log.length, 1);
  assert.ok(!JSON.stringify(log).includes(data.email));
});
