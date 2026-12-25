// Approximate signup hint only. Never use a place centre for jurisdiction or routing.
// GeoNames, CC BY 4.0. See ../data/README.md for columns and sources.
const places = require("../data/india-places.json");
const { getDistanceInMeters } = require("../utils/similarity");

module.exports = function nearbyCity([lng, lat]) {
  let nearest = null;
  let best = 10000;
  for (const [placeLat, placeLng, city, district, state] of places) {
    if (placeLat < lat - 0.1) continue;
    if (placeLat > lat + 0.1) break; // Sorted by latitude
    if (Math.abs(placeLng - lng) > 0.15) continue;
    const distance = getDistanceInMeters(lat, lng, placeLat, placeLng);
    if (distance >= best) continue;
    best = distance;
    nearest = {
      city,
      state,
      district:
        district && !district.endsWith(" Division") ? district : undefined,
      source: "nearby",
    };
  }
  return nearest;
};
