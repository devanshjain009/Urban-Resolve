export const tileUrl = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";

export const tileOptions = {
  attribution:
    '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
  // Identify the site to the tile service without sending page paths or queries.
  referrerPolicy: "strict-origin",
  maxZoom: 19,
};
