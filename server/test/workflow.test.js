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
const mail = require("../services/mail");
const { TOTP } = require("otpauth");
const inbox = new Map();
mail.available = () => true;
mail.deliver = async ({ to, text }) => {
  inbox.set(to, text);
};
const otp = (email) => inbox.get(email).split("\n")[2];
async function signupResident(agent, details) {
  const { password, ...fields } = details;
  const start = await agent
    .post(auth + "/register")
    .send(fields)
    .expect(202);
  assert.ok(!start.headers["set-cookie"]);
  assert.equal(await User.exists({ email: details.email }), null);
  return agent
    .post(auth + "/register")
    .send({ ...details, code: otp(details.email) })
    .expect(201);
}
async function enrol(agent, step) {
  assert.equal(step.body.step, "mfa");
  assert.ok(!step.headers["set-cookie"]);
  const code = new TOTP({ secret: step.body.setupKey }).generate();
  await agent.get(auth + "/me").expect(401);
  const result = await agent
    .post(auth + "/mfa")
    .send({ ticket: step.body.ticket, code })
    .expect(200);
  assert.ok(!result.body.user.mfaSecret);
  return result;
}
async function adminLogin(agent, user) {
  await agent
    .post(auth + "/login")
    .send(user)
    .expect(202);
  const step = await agent
    .post(auth + "/login")
    .send({ ...user, code: otp(user.email) })
    .expect(202);
  return enrol(agent, step);
}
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
test("citizen, assignment, officer completion and citizen verification", async () => {
  const citizen = request.agent(app),
    other = request.agent(app),
    admin = request.agent(app),
    employeeAgent = request.agent(app);
  const register = auth + "/register";
  await request(app)
    .post(register)
    .send({ ...account, role: "Admin" })
    .expect(403);
  const signup = await signupResident(citizen, account);
  assert.match(signup.headers["set-cookie"][0], /HttpOnly/);
  assert.ok(!signup.body.token);
  await citizen.get(auth + "/me").expect(200);
  await signupResident(other, { ...account, email: "other@example.invalid" });
  const result = await citizen
    .post(route)
    .send({ ...report, visibility: "PUBLIC" })
    .expect(201);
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
  await other
    .post(path + "/support")
    .expect(200)
    .expect((r) => assert.equal(r.body.supporters, 1));
  await other.post(path + "/support").expect(409);
  const afterVote = await other.get(route + "/feed").expect(200);
  assert.equal(afterVote.body.complaints[0].voted, true);
  assert.equal(afterVote.body.complaints[0].votes, 1);
  const beforeVote = await citizen.get(route + "/feed").expect(200);
  assert.equal(beforeVote.body.complaints[0].voted, false);
  await request(app)
    .get("/api/public/summary")
    .expect(200)
    .expect((r) => assert.doesNotMatch(r.text, /Private|@example|75.8529/));
  const boss = { ...account, email: "manager@example.invalid", role: "Admin" };
  await User.create(boss);
  await adminLogin(admin, boss);
  await citizen
    .post(register)
    .send({ ...account, role: "Builder" })
    .expect(403);
  await citizen.post("/api/staff").send(account).expect(403);
  const employee = {
    ...account,
    email: "officer@example.invalid",
    department: "Roads",
    level: 0,
  };
  await admin.post("/api/staff").send(employee).expect(400);
  await admin
    .post("/api/staff")
    .send({ ...employee, password: undefined, city: "Surat" })
    .expect(202);
  assert.equal(await User.exists({ email: employee.email }), null);
  const token = inbox.get(employee.email).split("#")[1].split("\n")[0];
  const join = await employeeAgent
    .post(auth + "/accept-invite")
    .send({ token, password: employee.password, department: "Water" })
    .expect(202);
  await employeeAgent
    .post(auth + "/accept-invite")
    .send({ token, password: employee.password })
    .expect(400);
  const data = await enrol(employeeAgent, join);
  assert.equal(data.body.user.department, "Roads");
  assert.equal(data.body.user.city, "Indore");
  const staffId = data.body.user.id;
  await employeeAgent.get(path).expect(404);
  await admin.patch(path).send({ priority: "HIGH" }).expect(200);
  assert.equal(await Complaint.countDocuments(), 1);
  await admin
    .patch(path + "/assign")
    .send({ staffId })
    .expect(200);
  await employeeAgent.get(path).expect(200);
  await employeeAgent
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
  assert.equal(updated.escalationBlocked, true);
  assert.equal(updated.escalationLevel, 0);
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
    const polling = client(url, {
      transports: ["polling"],
      reconnection: false,
      extraHeaders: { Cookie: cookie, Origin: require("../services/origin").origin },
    });
    t.after(() => polling.close());
    await once(polling, "connect");
    const polled = once(polling, "newNotification");
    const received = once(member, "newNotification");
    await require("../controller/notification.controller").createNotification(
      response.body.user.id,
      "Report changed",
      "/dashboard",
    );
    const [note] = await received;
    assert.equal(note.message, "Report changed");
    assert.deepEqual(await polled, [note]);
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

test("feed is local, excludes private and legacy reports, and only exposes safe fields", async () => {
  const local = request.agent(app),
    remote = request.agent(app);
  await local
    .post(auth + "/login")
    .send(account)
    .expect(200);
  await signupResident(remote, {
    ...account,
    email: "remote@example.invalid",
    city: "Surat",
  });
  const created = await local
    .post(route)
    .send({
      ...report,
      confirmDuplicate: true,
      title: "Secret report",
      location: { ...report.location, cityKey: "manual:surat", ward: "forged" },
    })
    .expect(201);
  assert.equal(created.body.complaint.visibility, "PRIVATE");
  assert.equal(created.body.complaint.location.cityKey, "manual:indore");
  assert.equal(created.body.complaint.location.ward, undefined);
  const privatePath = route + "/" + created.body.complaint._id;
  await local.post(privatePath + "/support").expect(409);
  await local
    .post(privatePath + "/comments")
    .send({ text: "No" })
    .expect(404);
  await local
    .post(route + "/check-duplicates")
    .send(report)
    .expect(200)
    .expect((r) => assert.deepEqual(r.body.duplicates, []));
  await remote.post(route).send(report).expect(400);
  await request(app)
    .get(route + "/feed")
    .expect(401);
  const publicReport = await Complaint.findOne({ visibility: "PUBLIC" });
  const path = route + "/" + publicReport.id;
  await remote
    .get(route + "/feed?city=Indore")
    .expect(200)
    .expect((r) => assert.equal(r.body.complaints.length, 0));
  await remote.post(path + "/support").expect(409);
  await remote
    .post(path + "/comments")
    .send({ text: "No" })
    .expect(404);
  await local
    .post(path + "/comments")
    .send({ text: "  " })
    .expect(400);
  await local
    .post(path + "/comments")
    .send({ text: "Thanks" })
    .expect(201);
  const feed = await local.get(route + "/feed").expect(200);
  assert.equal(feed.body.complaints.length, 1);
  assert.equal(feed.body.complaints[0].comments[0].text, "Thanks");
  assert.equal(feed.body.complaints[0].votes, 1);
  assert.doesNotMatch(
    feed.text,
    /Secret|address|coordinates|supporters|reporter|author|updatedBy|attachments|@example|assignmentHistory/,
  );
  await request(app)
    .get(route + "/heatmap")
    .expect(200)
    .expect((r) => assert.equal(r.body.length, 1));
  await request(app)
    .get("/api/public/summary")
    .expect(200)
    .expect((r) => assert.equal(r.body.totals, 1));
  const boss = {
    ...account,
    role: "Admin",
    city: "Surat",
    email: "surat@example.invalid",
  };
  await User.create(boss);
  const admin = request.agent(app);
  await adminLogin(admin, boss);
  await admin
    .get(route + "?city=Indore")
    .expect(200)
    .expect((r) => assert.equal(r.body.totalComplaints, 0));
  await admin.get(privatePath).expect(404);
  await admin
    .patch(privatePath + "/status")
    .send({ status: "RESOLVED" })
    .expect(404);
  await admin.get(route + "/export?city=Indore").expect(404);
});
test("ward routing, duplicate cron runs, successive handoffs, final authority and closure", async (t) => {
  const { Boundary, loadCities } = require("../services/cities");
  await Boundary.init();
  await Boundary.create({
    edition: "test",
    city: "Indore",
    ulb: "example",
    ward: "7",
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [75, 22],
          [76, 22],
          [76, 23],
          [75, 23],
          [75, 22],
        ],
      ],
    },
  });
  await loadCities("test");
  t.after(() => loadCities(null));
  const local = request.agent(app);
  await local
    .post(auth + "/login")
    .send(account)
    .expect(200);
  await local
    .post(route + "/locate")
    .send({ coordinates: [75.85, 22.72] })
    .expect(200)
    .expect((r) => assert.equal(r.body.ward, "7"));
  await local
    .post(route + "/locate")
    .send({ coordinates: [80, 25] })
    .expect(422);
  await local
    .post(route)
    .send({
      ...report,
      location: { city: "Indore", coordinates: { coordinates: [80, 25] } },
    })
    .expect(400);
  const people = [];
  for (let level = 0; level <= 3; level++)
    people.push(
      await User.create({
        ...account,
        role: "Staff",
        isEmailVerified: true,
        mfaEnabled: true,
        department: level === 3 ? "Executive" : "Roads",
        level,
        ward: level === 3 ? undefined : "7",
        profession: "Post " + level,
        email: "post" + level + "@example.invalid",
      }),
    );
  const {
    body: { complaint },
  } = await local
    .post(route)
    .send({ ...report, visibility: "PUBLIC" })
    .expect(201);
  assert.equal(complaint.location.ward, "7");
  assert.equal(complaint.location.cityKey, "ulb:example");
  const outside = request.agent(app);
  await outside
    .post(auth + "/login")
    .send({ ...account, email: "remote@example.invalid" })
    .expect(200);
  const path = route + "/" + complaint._id;
  await outside.post(path + "/support").expect(409);
  await outside
    .post(path + "/comments")
    .send({ text: "Outside" })
    .expect(404);
  assert.equal(complaint.assignedTo, people[0].id);
  assert.equal(complaint.slaHours, 72);
  const id = complaint._id;
  let now = new Date(complaint.dueAt);
  for (let level = 1; level <= 3; level++) {
    await Promise.all([checkSlaViolations(now), checkSlaViolations(now)]);
    const current = await Complaint.findById(id);
    assert.equal(current.assignedTo.toString(), people[level].id);
    assert.equal(current.escalationLevel, level);
    assert.equal(current.assignmentHistory.length, level + 1);
    assert.equal(current.dueAt.toISOString(), complaint.dueAt);
    now = new Date(now.getTime() + 86400000);
  }
  await checkSlaViolations(now);
  assert.equal((await Complaint.findById(id)).assignmentHistory.length, 4);
  const closed = await Complaint.findOne({ status: "RESOLVED" });
  assert.equal(closed.escalationLevel, 0);
});

test("signup can suggest a nearby city without a boundary edition and accepts a different home city", async () => {
  const path = "/api/public/cities/detect";
  for (const coordinates of [
    null,
    [],
    [75],
    [75, "22"],
    [181, 22],
    [75, -91],
    [75, 22, 0],
  ]) {
    await request(app).post(path).send({ coordinates }).expect(400);
  }
  await request(app)
    .post(path)
    .send({ coordinates: [0, 0] })
    .expect(422);
  const match = await request(app)
    .post(path)
    .send({ coordinates: [75.8529, 22.7182] })
    .expect(200);
  assert.equal(match.headers["cache-control"], "no-store");
  assert.deepEqual(match.body, {
    city: "Indore",
    state: "Madhya Pradesh",
    district: "Indore",
    source: "nearby",
  });
  const email = "traveller@example.invalid";
  await signupResident(request(app), {
    ...account,
    email,
    city: "Surat",
    coordinates: [75.8529, 22.7182],
    ward: "unsafe",
  });
  const saved = await User.findOne({ email }).lean();
  assert.equal(saved.city, "Surat");
  assert.equal(saved.coordinates, undefined);
  assert.equal(saved.ward, undefined);
});
test("signup allows manual cities alongside mapped cities and rejects ambiguous boundaries", async (t) => {
  const { Boundary, loadCities } = require("../services/cities");
  const area = {
    edition: "signup",
    city: "Chennai",
    district: "Chennai",
    state: "Tamil Nadu",
    ward: "058",
    ulb: "example2",
    geometry: {
      type: "Polygon",
      coordinates: [
        [
          [80, 13],
          [81, 13],
          [81, 14],
          [80, 14],
          [80, 13],
        ],
      ],
    },
  };
  await Boundary.create(area);
  await loadCities("signup");
  t.after(() => loadCities(null));
  const path = "/api/public/cities/detect";
  const coordinates = [80.2707, 13.0827];
  const response = await request(app)
    .post(path)
    .send({ coordinates })
    .expect(200);
  assert.deepEqual(response.body, {
    city: "Chennai",
    district: "Chennai",
    state: "Tamil Nadu",
    ward: "058",
    source: "boundary",
  });

  const list = await request(app)
    .get("/api/public/cities?include=places")
    .expect(200);
  for (const city of ["Chennai", "Indore", "Pune", "Surat"])
    assert.ok(list.body.includes(city));
  const nearby = await request(app)
    .post(path)
    .send({ coordinates: [75.8529, 22.7182] })
    .expect(200);
  assert.equal(nearby.body.source, "nearby");
  assert.equal(nearby.body.city, "Indore");
  await request(app)
    .post(path)
    .send({ coordinates: [0, 0] })
    .expect(422);
  const manual = request.agent(app);
  const signup = await signupResident(manual, {
    ...account,
    email: "manual@example.invalid",
    city: "  iNDoRe  ",
  });
  assert.equal(signup.body.user.city, "Indore");
  const entered = await manual
    .post(route)
    .send({ ...report, visibility: "PUBLIC", confirmDuplicate: true })
    .expect(201);
  assert.equal(entered.body.complaint.location.cityKey, "manual:indore");
  assert.equal(entered.body.complaint.location.ward, undefined);
  await manual
    .post(route + "/locate")
    .send({ coordinates })
    .expect(422);
  const unlisted = request.agent(app);
  const town = "Example Nagar";
  assert.ok(!list.body.includes(town));
  const typed = await signupResident(unlisted, {
    ...account,
    email: "unlisted@example.invalid",
    city: "Example  Nagar",
  });
  assert.equal(typed.body.user.city, town);
  const posted = await unlisted
    .post(route)
    .send({
      ...report,
      visibility: "PUBLIC",
      location: { ...report.location, city: town },
    })
    .expect(201);
  const feed = await unlisted.get(route + "/feed").expect(200);
  assert.deepEqual(
    feed.body.complaints.map((r) => r._id),
    [posted.body.complaint._id],
  );
  await manual
    .post(route + "/" + posted.body.complaint._id + "/support")
    .expect(409);
  const mapped = request.agent(app);
  await signupResident(mapped, {
    ...account,
    email: "mapped@example.invalid",
    city: "chennai",
  });
  await mapped
    .post(route + "/locate")
    .send({ coordinates })
    .expect(200)
    .expect((r) => assert.equal(r.body.ward, "058"));
  await mapped
    .post(route + "/locate")
    .send({ coordinates: [75.8529, 22.7182] })
    .expect(422);
  await Boundary.create({ ...area, ward: "059" });
  await request(app).post(path).send({ coordinates }).expect(422);
  await manual
    .post(route + "/locate")
    .send({ coordinates })
    .expect(422);
});
