const { OAuth2Client } = require("google-auth-library");
const { cookieOptions } = require("../middleware/auth");
const { randomToken, hash, fail, emailAddress } = require("./challenges");
const client = new OAuth2Client();
const cookie = "urban_google";
function options(req, res) {
  const localMail = require("./mail").localMailbox();
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) return res.json({ google: null, localMail });
  const nonce = randomToken();
  res.cookie(cookie, hash(nonce), { ...cookieOptions, maxAge: 600000 });
  res.json({ google: { clientId, nonce }, localMail });
}
async function identity(req) {
  const { credential } = req.body;
  const audience = process.env.GOOGLE_CLIENT_ID;
  const invalid =
    "Google sign-in failed. Please reload the page and try again.";
  if (
    !audience ||
    !req.cookies[cookie] ||
    typeof credential !== "string" ||
    credential.length > 10000
  )
    fail(invalid);
  let payload;
  try {
    const ticket = await client.verifyIdToken({
      idToken: credential,
      audience,
    });
    payload = ticket.getPayload();
  } catch {
    fail(invalid);
  }
  if (
    !payload?.sub ||
    !payload.nonce ||
    hash(payload.nonce) !== req.cookies[cookie] ||
    payload.email_verified !== true
  )
    fail(invalid);
  const email = emailAddress(payload.email);
  if (!email.endsWith("@gmail.com") && !payload.hd)
    fail("Please register with an email code for this address.");
  return { email, googleId: payload.sub, fullName: payload.name || "" };
}
module.exports = { identity, options, cookie };
