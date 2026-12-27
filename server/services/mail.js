const nodemailer = require("nodemailer");
const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID, createHmac } = require("node:crypto");
const { origin } = require("./origin");

function localMailbox() {
  return (
    process.env.MAIL_MODE === "file" &&
    process.env.NODE_ENV === "development" &&
    !process.env.RENDER
  );
}
function available() {
  return (
    localMailbox() ||
    Boolean(process.env.MAIL_RELAY_KEY) ||
    Boolean(process.env.SMTP_HOST && process.env.MAIL_FROM)
  );
}
async function relay(message) {
  if (!origin.startsWith("https://")) throw Error("Mail relay requires HTTPS");
  const body = JSON.stringify({ timestamp: Date.now(), message });
  const signature = createHmac("sha256", process.env.MAIL_RELAY_KEY)
    .update(body)
    .digest("hex");
  const response = await fetch(new URL("/api/mail", origin), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Mail-Signature": signature,
    },
    body,
    redirect: "error",
    signal: AbortSignal.timeout(25000),
  });
  if (response.status !== 204) throw Error("Mail relay unavailable");
}
let transport;
function smtpTransport() {
  if (!process.env.SMTP_HOST || !process.env.MAIL_FROM)
    throw Error("Mail is unavailable");
  if (process.env.SMTP_USER && !process.env.SMTP_PASS)
    throw Error("Missing SMTP password");
  const port = Number(process.env.SMTP_PORT || 587);
  transport ??= nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    requireTLS: true,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
    auth: process.env.SMTP_USER
      ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
      : undefined,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  return transport;
}
async function verifySMTP() {
  if (process.env.MAIL_RELAY_KEY) return relay(null);
  return smtpTransport().verify();
}
async function deliver({ to, subject, text }) {
  if (localMailbox()) {
    const directory = path.join(__dirname, "../.dev-mail");
    await fs.mkdir(directory, { recursive: true, mode: 0o700 });
    await fs.writeFile(
      path.join(directory, Date.now() + "-" + randomUUID() + ".txt"),
      ["To: " + to, subject, "", text].join("\n"),
      { mode: 0o600 },
    );
    return;
  }
  if (process.env.MAIL_RELAY_KEY) return relay({ to, subject, text });
  await smtpTransport().sendMail({
    from: process.env.MAIL_FROM,
    to: { address: to, name: "" },
    subject,
    text,
  });
}
module.exports = { deliver, localMailbox, available, verifySMTP };
