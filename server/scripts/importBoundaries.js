require("dotenv").config();
const mongoose = require("mongoose");
const fs = require("node:fs");
const { Boundary, catalog } = require("../services/cities");

async function run() {
  const [, , edition, file] = process.argv;
  if (!edition || !file) throw Error("Expected edition and GeoJSON file");
  const input = JSON.parse(fs.readFileSync(file, "utf8"));
  if (input.type !== "FeatureCollection")
    throw Error("Expected GeoJSON FeatureCollection");
  const rows = input.features.map(({ geometry, properties }) => {
    const { city, ulb, ward, district, state } = properties;
    if (
      !["Polygon", "MultiPolygon"].includes(geometry.type) ||
      typeof ulb !== "string"
    )
      throw Error("Expected Polygon/MultiPolygon and string ULB code");
    return { edition, city, ulb, ward, district, state, geometry };
  });
  catalog(rows);
  await mongoose.connect(process.env.MONGODB_URI);
  await Boundary.init();
  if (await Boundary.exists({ edition }))
    throw Error("Choose a fresh edition name.");
  await Boundary.insertMany(rows);
  console.log(
    "Imported",
    rows.length,
    "areas. Activate with BOUNDARY_SET=" +
      edition +
      " after checking coverage.",
  );
}
run()
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
