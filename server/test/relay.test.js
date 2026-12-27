const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID, createHmac } = require("node:crypto");

test("the mail relay signs a single recipient and rejects unexpected responses", async (t) => {
  process.env.APP_ORIGIN = "https://frontend.example.invalid";
  process.env.MAIL_RELAY_KEY = randomUUID();
  const mail = require("../services/mail");
  const message = {
    to: "resident@example.invalid",
    subject: "Urban Resolve · Verify your email",
    text: "Test",
  };
  const messages = [];
  t.mock.method(global, "fetch", async (url, options) => {
    assert.equal(String(url), "https://frontend.example.invalid/api/mail");
    assert.equal(options.method, "POST");
    assert.equal(options.redirect, "error");
    const digest = createHmac("sha256", process.env.MAIL_RELAY_KEY)
      .update(options.body)
      .digest("hex");
    assert.equal(options.headers["X-Mail-Signature"], digest);
    messages.push(JSON.parse(options.body).message);
    return { status: messages.length > 2 ? 200 : 204 };
  });
  await mail.verifySMTP();
  await mail.deliver(message);
  assert.deepEqual(messages, [null, message]);
  await assert.rejects(mail.deliver(message), /Mail relay unavailable/);
});
