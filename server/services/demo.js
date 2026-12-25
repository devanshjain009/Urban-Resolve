const email = "admin@gmail.com";
function local() {
  return process.env.NODE_ENV === "development" && !process.env.RENDER &&
    process.env.MONGODB_URI === "mongodb://127.0.0.1:27017/urban_resolve_dev" &&
    process.env.APP_ORIGIN === "http://localhost:5173";
}
function ready(user) {
  if (user.demoAdmin) return local() && user.role === "Admin" && user.email === email;
  return user.isEmailVerified && (user.role === "User" || user.mfaEnabled);
}
module.exports = { local, ready, email };
