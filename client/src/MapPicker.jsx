import React, { useEffect, useRef, useState } from "react";
import L from "leaflet";
export default function MapPicker({ onSelect, userLocation }) {
  const container = useRef(null),
    callback = useRef(onSelect);
  const [offline, setOffline] = useState(false),
    [position, setPosition] = useState(null);
  useEffect(() => {
    callback.current = onSelect;
  }, [onSelect]);
  useEffect(() => {
    const map = L.map(container.current).setView([20.5937, 78.9629], 5);
    let loaded = false;
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "© OpenStreetMap contributors",
    })
      .on("tileload", () => {
        loaded = true;
        setOffline(false);
      })
      .on("tileerror", () => {
        if (!loaded) setOffline(true);
      })
      .addTo(map);
    let marker;
    function pin({ lat, lng }) {
      marker?.remove();
      marker = L.circleMarker([lat, lng], {
        radius: 9,
        color: "#fff",
        fillColor: "#136ada",
        fillOpacity: 1,
      }).addTo(map);
      setPosition({ lat, lng });
      callback.current({ lat, lng });
    }
    map.on("click", (e) => pin(e.latlng));
    if (userLocation) {
      map.setView(userLocation, 15);
      pin(userLocation);
    }
    return () => map.remove();
  }, [userLocation]);
  return (
    <>
      <div
        id="map-picker"
        ref={container}
        style={{ height: 300, width: "100%" }}
      />
      {offline && (
        <p className="p-3 text-amber-200">
          Map tiles unavailable. Use your device location or enter coordinates
          below.
        </p>
      )}
      {position && (
        <p className="p-3 muted">
          Selected coordinates · {position.lat.toFixed(5)},{" "}
          {position.lng.toFixed(5)}
        </p>
      )}
    </>
  );
}
