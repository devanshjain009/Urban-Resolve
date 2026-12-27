import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "node:process";
import { Buffer } from "node:buffer";
import nodemailer from "nodemailer";

// Server-only Vercel function. Render signs each short-lived request.
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).end();
  if (!env.MAIL_RELAY_KEY || !env.SMTP_USER || !env.SMTP_PASS || !env.MAIL_FROM)
    return res.status(503).end();

  const { timestamp, message } = req.body || {};
  const signature = req.headers["x-mail-signature"];
  if (
    !Number.isSafeInteger(timestamp) ||
    Math.abs(Date.now() - timestamp) > 60000 ||
    typeof signature !== "string" ||
    !/^[a-f0-9]{64}$/.test(signature)
  )
    return res.status(401).end();
  const expected = createHmac("sha256", env.MAIL_RELAY_KEY)
    .update(JSON.stringify({ timestamp, message }))
    .digest();
  if (!timingSafeEqual(expected, Buffer.from(signature, "hex")))
    return res.status(401).end();

  const transport = nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 587,
    secure: false,
    requireTLS: true,
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
    disableFileAccess: true,
    disableUrlAccess: true,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });
  try {
    if (message === null) {
      await transport.verify();
    } else {
      const { to, subject, text } = message || {};
      if (
        typeof to !== "string" ||
        !/^[^@\s,;<>]+@[^@\s,;<>]+$/.test(to) ||
        typeof subject !== "string" ||
        !subject.startsWith("Urban Resolve · ") ||
        /[\r\n]/.test(subject) ||
        typeof text !== "string" ||
        text.length > 4096
      )
        return res.status(400).end();
      await transport.sendMail({
        from: env.MAIL_FROM,
        to: { address: to, name: "" },
        subject,
        text,
      });
    }
    return res.status(204).end();
  } catch {
    return res.status(502).end();
  }
}
