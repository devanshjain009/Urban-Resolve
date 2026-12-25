import { useEffect, useRef, useState } from "react";
import { LocateFixed, MapPin, LoaderCircle } from "lucide-react";
import { apiService } from "../api/apiService";

export default function HomeCityField({ cities, city, onChoose, disabled }) {
  const [suggestion, setSuggestion] = useState(null);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState("");
  const request = useRef(null);
  const input = useRef(null);
  useEffect(() => () => request.current?.abort(), []);

  function choose(value) {
    request.current?.abort();
    setPending(false);
    setSuggestion(null);
    setNotice("");
    onChoose(value);
  }

  async function detect() {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    setNotice("");
    setSuggestion(null);
    if (!navigator.geolocation || !window.isSecureContext) {
      setNotice("Location is unavailable. Type your home city above.");
      return;
    }
    setPending(true);
    try {
      const position = await new Promise((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: true,
          timeout: 12000,
          maximumAge: 60000,
        });
      });
      if (signal.aborted) return;
      const { latitude, longitude } = position.coords;
      const place = await apiService.detectCity([longitude, latitude], signal);
      if (!signal.aborted) setSuggestion(place);
    } catch (error) {
      if (signal.aborted) return;
      if (error.code === 1)
        setNotice("Location permission denied. Type your home city above.");
      else if (error.code === 3 || error.code === "ECONNABORTED")
        setNotice(
          "Location lookup timed out. Try again or type your home city above.",
        );
      else
        setNotice(
          error.response?.data?.message ||
            "Couldn’t find your location. Type your home city above.",
        );
    } finally {
      if (!signal.aborted) setPending(false);
    }
  }

  const query = city.trim().toLowerCase();
  const matches = query
    ? cities.filter((name) => name.toLowerCase().startsWith(query)).slice(0, 12)
    : [];
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label
          htmlFor="home-city"
          className="text-xs font-semibold text-slate-300 uppercase"
        >
          Home city *
        </label>
        <button
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-teal-200"
          type="button"
          disabled={pending || disabled}
          aria-busy={pending}
          onClick={detect}
        >
          {pending ? (
            <LoaderCircle size={16} className="animate-spin" />
          ) : (
            <LocateFixed size={16} />
          )}
          {pending ? "Finding city…" : "Use my location"}
        </button>
      </div>
      <input
        ref={input}
        id="home-city"
        name="city"
        type="text"
        list="city-suggestions"
        autoComplete="off"
        placeholder="Type your city, e.g. Indore"
        value={city}
        onChange={(e) => choose(e.target.value)}
        className="w-full"
        aria-describedby="city-help"
        maxLength={100}
        required
        disabled={disabled}
      />
      <datalist id="city-suggestions">
        {matches.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <p className="text-xs leading-relaxed text-slate-400" id="city-help">
        Choose a suggestion or type your city even if it isn’t listed. Your city
        sets your feed. Location is optional. We save only your chosen city.
      </p>
      <div aria-live="polite">
        {notice && <p className="text-sm text-amber-200">{notice}</p>}
        {suggestion && (
          <div className="rounded-xl border border-teal-300/30 bg-teal-300/5 p-4 space-y-2">
            <div className="flex items-center gap-2 text-sm text-teal-200">
              <MapPin size={16} />
              {suggestion.source === "boundary"
                ? "Municipal boundary match"
                : "Nearby city · approximate"}
            </div>
            <strong className="block text-lg">{suggestion.city}</strong>
            <p className="text-sm text-slate-300">
              {[
                suggestion.ward && "Ward " + suggestion.ward,
                suggestion.district && suggestion.district + " district",
                suggestion.state,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
            {suggestion.source === "nearby" && (
              <p className="text-xs text-slate-400">
                Based on{" "}
                <a
                  className="underline"
                  href="https://www.geonames.org/"
                  target="_blank"
                  rel="noreferrer"
                >
                  GeoNames
                </a>{" "}
                place centres. Ward boundaries are unavailable.
              </p>
            )}
            <p className="text-sm">Is this your home city?</p>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                disabled={disabled}
                className="primary"
                onClick={() => choose(suggestion.city)}
              >
                Use {suggestion.city}
              </button>
              <button
                type="button"
                disabled={disabled}
                className="soft"
                onClick={() => {
                  setSuggestion(null);
                  input.current?.select();
                }}
              >
                Choose manually
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
