const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const request = require("supertest");
const { randomUUID } = require("node:crypto");
process.env.JWT_SECRET = randomUUID();
process.env.NODE_ENV = "test";
delete process.env.RENDER;
const { app, io } = require("../server");
const { Complaint } = require("../models/Complaint");
const User = require("../models/user.model");
const { checkSlaViolations } = require("../jobs/slaMonitor");
const account = {
  role: "User",
  email: "citizen@example.invalid",
  fullName: "Test Person",
  city: "Indore",
  password: randomUUID().replaceAll("-", "") + "Aa1!",
};
const report = {
  title: "Road surface",
  description: "Private description",
  type: "Potholes",
  location: {
    city: "Indore",
    address: "Private address",
    coordinates: { type: "Point", coordinates: [75.8529, 22.7182] },
  },
};
const auth = "/api/auth";
const route = "/api/complaints";
test.before(async () => {
  await mongoose.connect(
    "mongodb://127.0.0.1:27137/urban_test_" + randomUUID().replaceAll("-", ""),
    { serverSelectionTimeoutMS: 3000 },
  );
  await Promise.all([Complaint.init(), User.init()]);
});
test.after(async () => {
  if (mongoose.connection.readyState === 1)
    await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  io.close();
});
test("public summary has no invented metrics", async () => {
  const { body } = await request(app).get("/api/public/summary").expect(200);
  assert.equal(body.totals, 0);
  assert.equal(body.averageResolutionHours, null);
  assert.deepEqual(body.recentComplaints, []);
});
test("citizen, assignment, builder completion and citizen verification", async () => {
  const citizen = request.agent(app),
    other = request.agent(app),
    admin = request.agent(app),
    builder = request.agent(app);
  const register = auth + "/register";
  await request(app)
    .post(register)
    .send({ ...account, role: "Admin" })
    .expect(403);
  const signup = await citizen.post(register).send(account).expect(201);
  assert.match(signup.headers["set-cookie"][0], /HttpOnly/);
  assert.ok(!signup.body.token);
  await citizen.get(auth + "/me").expect(200);
  await other
    .post(register)
    .send({ ...account, email: "other@example.invalid" })
    .expect(201);
  const result = await citizen.post(route).send(report).expect(201);
  const id = result.body.complaint._id,
    path = route + "/" + id;
  await other.get(path).expect(403);
  await citizen
    .patch(path + "/status")
    .send({ status: "RESOLVED" })
    .expect(403);
  await other
    .get(route)
    .expect(200)
    .expect((r) => assert.equal(r.body.totalComplaints, 0));
  await other
    .post(route + "/check-duplicates")
    .send(report)
    .expect(200)
    .expect((r) => assert.equal(r.body.duplicates[0].id, id));
  await other.post(path + "/support").expect(200);
  await other.post(path + "/support").expect(409);
  await request(app)
    .get("/api/public/summary")
    .expect(200)
    .expect((r) => assert.doesNotMatch(r.text, /Private|@example|75.8529/));
  const boss = { ...account, email: "manager@example.invalid", role: "Admin" };
  await User.create(boss);
  await admin
    .post(auth + "/login")
    .send(boss)
    .expect(200);
  const firm = { ...account, email: "firm@example.invalid", role: "Builder" };
  const registration = await builder
    .post(register)
    .field(firm)
    .attach("certificate", Buffer.from("%PDF-1.4\n%%EOF"), "proof.pdf")
    .expect(201);
  await builder
    .post(auth + "/login")
    .send(firm)
    .expect(403);
  const pending = await admin.get(auth + "/builders/pending").expect(200);
  const cert = pending.body.builders[0].certificate;
  await other.get(cert).expect(403);
  await admin.get(cert).expect(200);
  const staffId = registration.body.user.id;
  await admin
    .patch(auth + "/builders/" + staffId + "/approve")
    .expect(200)
    .expect((r) => assert.ok(!r.body.builder.password));
  await builder
    .post(auth + "/login")
    .send(firm)
    .expect(200);
  await builder.get(path).expect(403);
  await admin.patch(path).send({ priority: "HIGH" }).expect(200);
  assert.equal(await Complaint.countDocuments(), 1);
  await admin
    .patch(path + "/assign")
    .send({ staffId })
    .expect(200);
  await builder.get(path).expect(200);
  await builder
    .patch(path + "/status")
    .send({ status: "COMPLETED" })
    .expect(200);
  await other
    .patch(path + "/verify")
    .send({ action: "CONFIRM" })
    .expect(409);
  await citizen
    .patch(path + "/verify")
    .send({ action: "CONFIRM" })
    .expect(200);
  await admin.get(route + "/export").expect(200);
  await request(app)
    .get("/api/public/summary")
    .expect(200)
    .expect((r) => assert.equal(r.body.resolvedRate, 100));
  await citizen.post(auth + "/logout").expect(204);
  await citizen.get(auth + "/me").expect(401);
  await citizen
    .post(auth + "/login")
    .send(account)
    .expect(200);
  await citizen
    .post(route)
    .attach("image", Buffer.from("invalid"), "file.jpg")
    .expect(400);
});
test("overdue reports escalate once", async () => {
  const c = await Complaint.create({ ...report, dueAt: new Date(0) });
  await checkSlaViolations();
  await checkSlaViolations();
  const updated = await Complaint.findById(c.id);
  assert.equal(updated.status, "ESCALATED");
  assert.equal(updated.statusHistory.length, 2);
});
test(
  "only an authenticated socket joins the user notification room",
  { timeout: 8000 },
  async (t) => {
    const { server } = require("../server");
    const client = require("socket.io-client");
    const { once } = require("node:events");
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const url = "http://127.0.0.1:" + server.address().port;
    const options = { transports: ["websocket"], reconnection: false };
    const guest = client(url, options);
    t.after(() => guest.close());
    const [err] = await once(guest, "connect_error");
    assert.equal(err.message, "Unauthorized");
    const response = await request(app)
      .post(auth + "/login")
      .send(account)
      .expect(200);
    const cookie = response.headers["set-cookie"][0].split(";")[0];
    const member = client(url, {
      ...options,
      extraHeaders: { Cookie: cookie },
    });
    t.after(() => member.close());
    await once(member, "connect");
    const received = once(member, "newNotification");
    await require("../controller/notification.controller").createNotification(
      response.body.user.id,
      "Report changed",
      "/dashboard",
    );
    const [note] = await received;
    assert.equal(note.message, "Report changed");
  },
);
test("private photo storage survives a separate login", async () => {
  const owner = request.agent(app);
  await owner
    .post(auth + "/login")
    .send(account)
    .expect(200);
  const photo = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
  );
  const { body } = await owner
    .post(route)
    .field({
      ...report,
      location: JSON.stringify(report.location),
      confirmDuplicate: "true",
    })
    .attach("image", photo, "test.png")
    .expect(201);
  const src = body.complaint.attachments[0];
  await request(app).get(src).expect(401);
  const again = request.agent(app);
  await again
    .post(auth + "/login")
    .send(account)
    .expect(200);
  const download = await again.get(src).expect(200);
  assert.deepEqual(download.body, photo);
  await again
    .post(auth + "/logout")
    .set("Origin", "https://unrelated.invalid")
    .expect(403);
  await again.get(auth + "/me").expect(200);
});
