// Source: Greater Chennai Corporation, GCCPublic / GCC_AdminBoundary, layer 4.
const fs = require("node:fs");
const url =
  "https://gisgcc.chennaicorporation.gov.in/server/rest/services/GCCPublic/GCC_AdminBoundary/MapServer/4/query?where=1%3D1&outFields=ward&outSR=4326&returnGeometry=true&f=geojson";
async function download() {
  const target = process.argv[2];
  if (!target) throw Error("Supply a new output path ending in .geojson");
  const result = await fetch(url, { signal: AbortSignal.timeout(60000) });
  if (!result.ok) throw Error("GCC returned " + result.status);
  const data = await result.json();
  if (
    data.type !== "FeatureCollection" ||
    data.features.length !== 200 ||
    data.exceededTransferLimit
  )
    throw Error(
      "Unexpected GCC coverage. Check the ward edition before importing.",
    );
  const wards = new Set();
  for (const feature of data.features) {
    const ward = String(feature.properties.ward).trim();
    if (!/^\d+$/.test(ward) || wards.has(ward))
      throw Error("Invalid or duplicate ward " + ward);
    wards.add(ward);
    feature.properties = {
      ward,
      city: "Chennai",
      district: "Chennai",
      state: "Tamil Nadu",
      ulb: "252294",
    };
  }
  fs.writeFileSync(
    target,
    JSON.stringify({
      type: "FeatureCollection",
      features: data.features,
      source: url,
      retrieved: new Date(),
    }),
    { flag: "wx" },
  );
  console.log("Saved", wards.size, "GCC wards in", target);
}
download().catch((err) => {
  console.error(err.cause?.message || err.message);
  process.exitCode = 1;
});
