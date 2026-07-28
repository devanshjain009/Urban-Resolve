const nodemailer = require('nodemailer');

const sendEmail = async (options) => {
  // Mock email for local development if credentials aren't configured
  if (!process.env.EMAIL_HOST || !process.env.EMAIL_USER) {
    console.log("\n✉️ ================= MOCK EMAIL ================= ✉️");
    console.log(`To:      ${options.email}`);
    console.log(`Subject: ${options.subject}`);
    console.log(`Message: ${options.message}`);
    console.log("✉️ ============================================== ✉️\n");
    return;
  }

  // 1) Create a transporter
  const transporter = nodemailer.createTransport({
    host: process.env.EMAIL_HOST,
    port: process.env.EMAIL_PORT,
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_PASS,
    },
  });

  // 2) Define the email options
  const mailOptions = {
    from: 'The Caravan Chronicle <noreply@caravanchronicle.com>',
    to: options.email,
    subject: options.subject,
    text: options.message,
    // html: options.html,
  };

  // 3) Actually send the email
  await transporter.sendMail(mailOptions);
};

module.exports = sendEmail;
