import React, { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet.heat";
import { tileOptions, tileUrl } from "./mapTiles";
export default function CityMap() {
  const [tileError, setTileError] = useState(false);
  const ref = useRef(null),
    [message, setMessage] = useState("Loading report locations…");
  useEffect(() => {
    const map = L.map(ref.current, { scrollWheelZoom: false }).setView(
      [22, 79],
      4,
    );
    const abort = new AbortController();
    L.tileLayer(tileUrl, tileOptions)
      .on("tileerror", () => setTileError(true))
      .on("tileload", () => setTileError(false))
      .addTo(map);
    fetch("/api/complaints/heatmap", { signal: abort.signal })
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then((rows) => {
        if (abort.signal.aborted) return;
        const layer = L.layerGroup().addTo(map);
        const points = rows.map(({ lat, lng, status, city }) => {
          const label = document.createElement("span");
          label.textContent = city + " · " + status.replaceAll("_", " ");
          L.circleMarker([lat, lng], {
            color: "#fff",
            fillColor: "#0758bd",
            radius: 8,
            fillOpacity: 1,
          })
            .bindPopup(label)
            .addTo(layer);
          return [lat, lng, 1];
        });
        if (points.length) {
          map.fitBounds(points, { maxZoom: 12, padding: [25, 25] });
          L.control
            .layers({
              Locations: layer,
              Heatmap: L.heatLayer(points, { radius: 25 }),
            })
            .addTo(map);
        }
        setMessage(
          points.length
            ? "Locations are approximate to protect privacy."
            : "No mapped reports yet.",
        );
      })
      .catch(() => {
        if (!abort.signal.aborted)
          setMessage("Report locations are unavailable.");
      });
    return () => {
      abort.abort();
      map.remove();
    };
  }, []);
  return (
    <>
      <div ref={ref} className="cityMap" />
      <p role="status">
        {tileError
          ? "Map tiles unavailable. Switch to the list for recent reports."
          : message}
      </p>
    </>
  );
}
