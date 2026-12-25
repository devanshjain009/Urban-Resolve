const mongoose = require("mongoose");
const schema = new mongoose.Schema({
  edition: { type: String, required: true },
  city: { type: String, required: true },
  ulb: { type: String, required: true },
  district: String,
  state: String,
  ward: String,
  geometry: { type: Object, required: true },
});
schema.index({ edition: 1, geometry: "2dsphere" });
const Boundary = mongoose.model("Boundary", schema);

const normalize = (value) =>
  value.trim().normalize("NFC").replace(/\s+/gu, " ");
const key = (value) => normalize(value).toLowerCase();
const exact = (value) =>
  new RegExp(
    "^" + normalize(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$",
    "i",
  );
// The map catalog defines where ward checks apply, not who can sign up.
const placeNames = new Map(
  require("../data/india-places.json").map(([, , city]) => [key(city), city]),
);
const nearbyCity = require("./nearbyCity");
let directory = null;

function catalog(rows) {
  const cities = new Map(),
    labels = new Map();
  for (const { city, ulb } of rows) {
    if (
      !city ||
      !ulb ||
      city !== normalize(city) ||
      city.length > 100 ||
      (cities.has(key(city)) && cities.get(key(city)).ulb !== ulb) ||
      (labels.has(ulb) && labels.get(ulb) !== city)
    )
      throw Error("Use one unique, consistent city label per ULB code.");
    cities.set(key(city), { city, ulb });
    labels.set(ulb, city);
  }
  if (!cities.size) throw Error("Boundary edition is empty.");
  return cities;
}
async function loadCities(edition = process.env.BOUNDARY_SET) {
  if (!edition) {
    directory = null;
    return;
  }
  const rows = await Boundary.find({ edition }).select("city ulb").lean();
  directory = { edition, cities: catalog(rows) };
}
function membership(city) {
  if (typeof city !== "string" || !city.trim() || city.length > 100)
    return null;
  const name = key(city);
  const mapped = directory?.cities.get(name);
  if (mapped) return { ...mapped, cityKey: "ulb:" + mapped.ulb };
  return {
    city: placeNames.get(name) || normalize(city),
    cityKey: "manual:" + name,
  };
}
function cityList(includePlaces = false) {
  const mapped = directory
    ? [...directory.cities.values()].map((c) => c.city)
    : [];
  if (!includePlaces) return mapped.sort();
  return [...new Set([...mapped, ...placeNames.values()])].sort();
}
async function locate(user, location) {
  const member = membership(user.city);
  if (
    !member ||
    typeof location.city !== "string" ||
    key(location.city) !== key(member.city)
  )
    return null;
  const coordinates = {
    type: "Point",
    coordinates: location.coordinates.coordinates,
  };
  const address =
    typeof location.address === "string"
      ? location.address.trim().slice(0, 500)
      : "";
  if (!directory) return { ...member, address, coordinates };
  const match = await matchBoundary(coordinates.coordinates);
  // Unmapped cities use the resident's choice only outside all known polygons.
  if (!member.ulb && match === undefined)
    return { ...member, address, coordinates };
  if (!match || match.ulb !== member.ulb) return null;
  const { ward, district, state } = match;
  return {
    ...member,
    ward,
    district,
    state,
    edition: directory.edition,
    address,
    coordinates,
  };
}

async function matchBoundary(coordinates) {
  const matches = await Boundary.find({
    edition: directory.edition,
    geometry: { $geoIntersects: { $geometry: { type: "Point", coordinates } } },
  })
    .select("city ulb ward district state -_id")
    .limit(2)
    .lean();
  // Distinguish missing coverage from overlapping polygons.
  if (!matches.length) return undefined;
  if (matches.length > 1) return null;
  const match = matches[0];
  // The original Chennai pilot imported ward geometries before state was included.
  if (!match.state && match.ulb === "252294" && match.city === "Chennai")
    match.state = "Tamil Nadu";
  return match;
}

async function suggestCity(coordinates) {
  const match = directory ? await matchBoundary(coordinates) : undefined;
  if (match === null) return null;
  if (match === undefined) {
    const nearby = nearbyCity(coordinates);
    // A nearby city centre must not override a known municipal border.
    if (nearby && !directory?.cities.has(key(nearby.city))) return nearby;
    return null;
  }
  const { city, ward, district, state } = match;
  return { city, ward, district, state, source: "boundary" };
}
function hasWard(ulb, ward) {
  return (
    directory && Boundary.exists({ edition: directory.edition, ulb, ward })
  );
}
module.exports = {
  suggestCity,
  hasWard,
  Boundary,
  loadCities,
  cityList,
  catalog,
  locate,
  membership,
  exact,
  key,
};
