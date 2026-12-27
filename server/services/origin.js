const renderOrigin = process.env.RENDER_EXTERNAL_URL
  ? new URL(process.env.RENDER_EXTERNAL_URL).origin
  : null;
const url = new URL(
  process.env.APP_ORIGIN || renderOrigin || "http://localhost:5173",
);
if (
  !["http:", "https:"].includes(url.protocol) ||
  (renderOrigin && url.protocol !== "https:") ||
  url.username ||
  url.password ||
  url.pathname !== "/" ||
  url.search ||
  url.hash
) {
  throw Error("APP_ORIGIN must be a browser origin, using HTTPS on Render.");
}
module.exports = {
  origin: url.origin,
  redirectFrontend: Boolean(renderOrigin && renderOrigin !== url.origin),
};
