import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { apiService } from "../api/apiService";
import MapPicker from "../MapPicker";

import { useUser } from "../context/shared";
const problemOptions = [
  "Abandoned Vehicle",
  "Air Quality",
  "Animal Control",
  "Broken Pipe",
  "Clogged Drain",
  "Electric Shortage",
  "Electricity",
  "Faulty Wiring",
  "Fire Hazard",
  "Garbage",
  "Graffiti",
  "Health Hazard",
  "Illegal Parking",
  "Lighting",
  "Noise Complaint",
  "Other",
  "Park Maintenance",
  "Pest Control",
  "Potholes",
  "Power Outage",
  "Public Restroom Issue",
  "Recycling Issue",
  "Road Blockage",
  "Road Damage",
  "Safety",
  "Sewage Issue",
  "Street Cleaning",
  "Street Light Failure",
  "Traffic Signal Issue",
  "Tree Damage",
  "Vandalism",
  "Waste Management",
  "Water Leakage",
  "Water Supply Issue",
];
const priorityOptions = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];

const ComplaintForm = () => {
  const navigate = useNavigate();
  const { user } = useUser();
  const [available, setAvailable] = useState(false),
    [suggestions, setSuggestions] = useState(false);
  React.useEffect(() => {
    fetch("/api/health")
      .then((r) => r.json())
      .then((r) => setAvailable(r.analysis))
      .catch(() => {});
  }, []);

  const [formData, setFormData] = useState({
    title: "",
    description: "",
    visibility: "PRIVATE",
    type: "",
    priority: "MEDIUM",
    location: {
      address: "",
      city: user.city,
      coordinates: { type: "Point", coordinates: [] },
    },
    attachments: [],
  });

  const [area, setArea] = useState("");
  const point = formData.location.coordinates.coordinates;
  React.useEffect(() => {
    if (!point.length) return;
    let current = true;
    apiService
      .locate(point)
      .then(({ city, ward, district, ulb }) => {
        if (current)
          setArea(
            ulb
              ? [
                  city,
                  ward && "Ward " + ward,
                  district && district + " district",
                  "ULB " + ulb,
                ]
                  .filter(Boolean)
                  .join(" · ")
              : city + " · Self-declared city. Boundary checks are off.",
          );
      })
      .catch((err) => {
        if (current)
          setArea(
            err.response?.data?.message || "Could not check pin. Try again.",
          );
      });
    return () => {
      current = false;
    };
  }, [point]);
  const [manual, setManual] = useState({ lat: "", lng: "" });
  const [image, setImage] = useState(null);
  const [preview, setPreview] = useState(null);
  React.useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview],
  );
  const [loading, setLoading] = useState(false);
  const [supportingId, setSupportingId] = useState(null);
  const [error, setError] = useState("");
  const [userLocation, setUserLocation] = useState(null);
  const [duplicates, setDuplicates] = useState(null);
  const [analyzingFlag, setAnalyzingFlag] = useState(false);
  const [aiGenerated, setAiGenerated] = useState(false);

  // ✅ Handle input changes
  const handleChange = (e) => {
    const { name, value } = e.target;

    // handle nested location
    if (name === "address") {
      setFormData((prev) => ({
        ...prev,
        location: { ...prev.location, [name]: value },
      }));
      return;
    }

    setFormData((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  const handleMapSelect = ({ lat, lng }) => {
    setFormData((prev) => ({
      ...prev,
      location: {
        ...prev.location,
        coordinates: { type: "Point", coordinates: [lng, lat] },
      },
    }));
  };

  const handleUseMyLocation = () => {
    if (!navigator.geolocation) {
      setError("Geolocation not supported.");
      return;
    }
    setError("");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        setUserLocation({ lat: latitude, lng: longitude });
        setFormData((prev) => ({
          ...prev,
          location: {
            ...prev.location,
            coordinates: { type: "Point", coordinates: [longitude, latitude] },
          },
        }));
      },
      () => setError("Unable to fetch your location."),
    );
  };

  const handleImageChange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    if (file.size > 3145728) {
      setError("Use an image smaller than 3 MB.");
      setImage(null);
      setPreview(null);
      e.target.value = "";
      return;
    }
    setImage(file);
    setPreview(URL.createObjectURL(file));
    setError("");
    setAiGenerated(false);
    if (!suggestions) return;
    setAnalyzingFlag(true);
    setError("");
    setAiGenerated(false);

    try {
      const res = await apiService.analyzeImage(file);
      if (res && res.analysis) {
        const { title, description, type, priority } = res.analysis;
        setFormData((prev) => ({
          ...prev,
          title: title || prev.title,
          description: description || prev.description,

          type: type || prev.type,
          priority: priority || prev.priority,
          attachments: res.filePath ? [res.filePath] : [],
        }));
        setAiGenerated(true);
      }
    } catch (err) {
      console.error(err);
      setError(
        err.response?.data?.message ||
          err.message ||
          "Failed to analyze image using Gemini AI. You can still fill fields manually.",
      );
    } finally {
      setAnalyzingFlag(false);
    }
  };

  const handleSupport = async (complaintId) => {
    try {
      setSupportingId(complaintId);
      setError("");
      await apiService.supportComplaint(complaintId);
      navigate("/dashboard/citizen?feed=city");
    } catch (err) {
      console.error(err);
      setError(
        err.response?.data?.message ||
          err.message ||
          "Failed to support complaint.",
      );
    } finally {
      setSupportingId(null);
    }
  };

  const handleCreateComplaintDirectly = async () => {
    try {
      setLoading(true);
      setError("");
      const { title, description } = formData;
      const payload = {
        ...formData,
        title: title.trim(),
        description: description.trim(),
        confirmDuplicate: true,
      };
      await apiService.createComplaint(payload, image);
      navigate("/dashboard/citizen");
    } catch (err) {
      console.error(err);
      setError(
        err.response?.data?.message ||
          err.message ||
          "Failed to submit complaint.",
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");

    const { title, description, type, location } = formData;

    if (!title.trim() || !description.trim()) {
      setError("Please provide a title and description.");
      return;
    }

    if (!type) {
      setError("Please select the problem type.");
      return;
    }

    if (!location.coordinates.coordinates?.length) {
      setError("Please mark the issue location on the map.");
      return;
    }

    try {
      setLoading(true);

      const payload = {
        ...formData,
        title: title.trim(),
        description: description.trim(),
      };

      // Check duplicates first
      const dupResults = await apiService.checkDuplicates(payload);
      if (
        dupResults &&
        dupResults.duplicates &&
        dupResults.duplicates.length > 0
      ) {
        setDuplicates(dupResults.duplicates);
      } else {
        // Create directly if no duplicates
        await apiService.createComplaint(payload, image);
        navigate("/dashboard/citizen");
      }
    } catch (err) {
      console.error(err);
      if (err.response?.status === 409 && err.response?.data?.duplicates) {
        setDuplicates(err.response.data.duplicates);
      } else {
        setError(
          err.response?.data?.message ||
            err.message ||
            "Failed to submit complaint.",
        );
      }
    } finally {
      setLoading(false);
    }
  };

  if (duplicates && duplicates.length > 0) {
    return (
      <div className="max-w-2xl mx-auto space-y-6">
        <header className="flex flex-col gap-2">
          <h1 className="text-2xl font-bold text-slate-100 font-serif">
            We found similar complaints nearby
          </h1>
          <p className="text-sm text-slate-400">
            A similar issue might already be reported in your area. You can
            support an existing complaint to show others are affected, or
            proceed to submit your own.
          </p>
        </header>

        <div className="space-y-4">
          {duplicates.map((dup, index) => (
            <div
              key={dup.id}
              className="glass-card hover:border-slate-600 rounded-2xl p-6 transition-all border border-slate-800 bg-slate-900/60 flex flex-col md:flex-row md:items-center md:justify-between gap-4"
            >
              <div className="space-y-2">
                <div className="flex items-center gap-3">
                  <span className="text-slate-500 font-semibold">
                    {index + 1}.
                  </span>
                  <h3 className="text-lg font-bold text-white">{dup.title}</h3>
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-400">
                  <span className="flex items-center gap-1 text-xs">
                    📍 {dup.distance} away
                  </span>
                  <span className="flex items-center gap-1 text-xs">
                    👥 Supported by {dup.supporters} citizens
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-xs font-semibold uppercase ${
                      dup.status === "OPEN"
                        ? "bg-blue-500/20 text-blue-300 pointer-events-none"
                        : dup.status === "IN_PROGRESS"
                          ? "bg-yellow-500/20 text-yellow-300 pointer-events-none"
                          : dup.status === "ESCALATED"
                            ? "bg-red-500/20 text-red-300 pointer-events-none"
                            : "bg-green-500/20 text-green-300 pointer-events-none"
                    }`}
                  >
                    {dup.status}
                  </span>
                  <span className="text-teal-400 text-xs">
                    ({Math.round(dup.similarity * 100)}% match)
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleSupport(dup.id)}
                disabled={loading || supportingId !== null}
                aria-busy={supportingId === dup.id}
                className="btn-primary-gradient px-4 py-2 rounded-xl text-slate-950 font-bold hover:cursor-pointer disabled:bg-slate-700 disabled:cursor-not-allowed text-sm whitespace-nowrap align-self-end md:align-self-auto"
              >
                {supportingId === dup.id
                  ? "Upvoting…"
                  : "Support this Complaint"}
              </button>
            </div>
          ))}
        </div>

        {error && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-sm text-rose-200">
            {error}
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-4 justify-between pt-4 border-t border-slate-800">
          <button
            type="button"
            disabled={loading || supportingId !== null}
            onClick={() => setDuplicates(null)}
            className="px-5 py-2.5 rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800 transition text-sm font-semibold hover:cursor-pointer"
          >
            ← Go Back and Edit
          </button>
          <button
            type="button"
            onClick={handleCreateComplaintDirectly}
            disabled={loading || supportingId !== null}
            className="px-5 py-2.5 rounded-lg bg-teal-500 text-slate-950 hover:bg-teal-400 hover:cursor-pointer transition text-sm font-semibold disabled:bg-slate-700 disabled:cursor-not-allowed"
          >
            {loading
              ? "Submitting..."
              : "None of these match, Register New Complaint"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 reportForm">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold text-slate-100">
          Report a New Issue
        </h1>
        <p className="text-sm text-slate-400">
          Describe the issue and place the pin in your registered municipality.
        </p>
      </header>

      {/* 🧠 Gemini AI Classification Banner Notifications */}
      {analyzingFlag && (
        <div className="flex items-center gap-3 p-4 rounded-xl border border-teal-500/30 bg-teal-950/20 text-teal-200 animate-pulse mb-6">
          <span className="flex h-3 w-3 relative">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-teal-400 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-3 w-3 bg-teal-500"></span>
          </span>
          <span className="text-sm font-medium animate-pulse">
            Gemini AI is analyzing your image to suggest fields...
          </span>
        </div>
      )}

      {aiGenerated && !analyzingFlag && (
        <div className="flex items-center justify-between p-4 rounded-xl border border-emerald-500/30 bg-emerald-950/20 text-emerald-200 mb-6 shadow-md transition-all duration-300">
          <div className="flex items-center gap-2">
            <span className="text-lg">✨</span>
            <span className="text-sm font-medium">
              Gemini successfully classified the issue! Please review and modify
              details before submitting.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setAiGenerated(false)}
            className="text-xs font-semibold text-emerald-400 hover:text-emerald-300 px-2 py-1 rounded bg-emerald-900/40 hover:bg-emerald-900/60 transition cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="space-y-6 rounded-xl border border-slate-800 bg-slate-900/50 p-6"
      >
        <fieldset>
          <legend className="mb-2 font-semibold">
            Who can see this complaint?
          </legend>
          <div className="grid grid-cols-2 gap-3">
            {["PRIVATE", "PUBLIC"].map((value) => (
              <label key={value} className="audience">
                <input
                  type="radio"
                  name="visibility"
                  value={value}
                  checked={formData.visibility === value}
                  onChange={handleChange}
                />
                {value === "PRIVATE" ? "Private" : "Public in " + user.city}
              </label>
            ))}
          </div>
          <p className="muted text-sm mt-2">
            {formData.visibility === "PRIVATE"
              ? "Only you and authorized municipal staff can view this report."
              : "Residents can read the title and description, upvote and comment. The public map shows an approximate location. Your name, address field and photo stay private. Leave personal details out of the text."}
          </p>
        </fieldset>
        <div>
          <div className="flex justify-between items-center mb-2">
            <label className="block text-xs uppercase text-slate-500">
              Title
            </label>
            {aiGenerated && formData.title && (
              <span className="text-[10px] text-teal-300 bg-teal-500/10 px-2 py-0.5 rounded-full font-semibold flex items-center gap-1">
                ✨ Suggested
              </span>
            )}
          </div>
          <input
            aria-label="Title"
            type="text"
            name="title"
            maxLength={150}
            value={formData.title}
            onChange={handleChange}
            className="w-full rounded-lg bg-slate-800 px-3 py-2 text-slate-100 outline-none border border-slate-700 focus:border-teal-500"
            placeholder="Enter issue title"
            required
          />
        </div>

        <label className="block">
          Problem type
          <select
            className="w-full mt-2"
            name="type"
            aria-label="Problem type"
            value={formData.type}
            onChange={handleChange}
            required
          >
            <option value="">Choose the issue</option>
            {problemOptions.map((opt) => (
              <option key={opt}>{opt}</option>
            ))}
          </select>
        </label>
        {/* Description */}
        <div>
          <div className="flex justify-between items-center mb-2">
            <label className="block text-xs uppercase text-slate-500">
              Description
            </label>
            {aiGenerated && formData.description && (
              <span className="text-[10px] text-teal-300 bg-teal-500/10 px-2 py-0.5 rounded-full font-semibold flex items-center gap-1">
                ✨ Suggested
              </span>
            )}
          </div>
          <textarea
            aria-label="Description"
            name="description"
            maxLength={4000}
            rows="4"
            value={formData.description}
            onChange={handleChange}
            className="w-full rounded-lg bg-slate-800 px-3 py-2 text-slate-100 outline-none border border-slate-700 focus:border-teal-500"
            placeholder="Describe the issue in detail..."
            required
          ></textarea>
        </div>

        {/* Priority */}
        <div>
          <div className="flex justify-between items-center mb-2">
            <label className="block text-xs uppercase text-slate-500">
              Priority / Severity
            </label>
            {aiGenerated && formData.priority && (
              <span className="text-[10px] text-teal-300 bg-teal-500/10 px-2 py-0.5 rounded-full font-semibold flex items-center gap-1">
                ✨ Suggested
              </span>
            )}
          </div>
          <select
            aria-label="Priority"
            name="priority"
            value={formData.priority}
            onChange={handleChange}
            className="w-full rounded-lg bg-slate-800 px-3 py-2 text-slate-100 border border-slate-700 focus:border-teal-500"
          >
            {priorityOptions.map((opt) => (
              <option key={opt}>{opt}</option>
            ))}
          </select>
        </div>

        {/* Address and City */}
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-xs uppercase text-slate-500 mb-2">
              Address
            </label>
            <input
              aria-label="Address"
              type="text"
              name="address"
              value={formData.location.address}
              onChange={handleChange}
              className="w-full rounded-lg bg-slate-800 px-3 py-2 text-slate-100 border border-slate-700 focus:border-teal-500"
              placeholder="Enter address"
            />
          </div>
          <div>
            <label className="block text-xs uppercase text-slate-500 mb-2">
              City
            </label>
            <input
              aria-label="City"
              type="text"
              name="city"
              readOnly
              value={formData.location.city}
              onChange={handleChange}
              className="w-full rounded-lg bg-slate-800 px-3 py-2 text-slate-100 border border-slate-700 focus:border-teal-500"
              placeholder="Enter city"
            />
          </div>
        </div>

        {/* Image Upload */}
        <div>
          <label className="block text-xs uppercase text-slate-500 mb-2">
            Attach image · JPEG, PNG or WebP up to 3 MB
          </label>
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={handleImageChange}
            className="w-full text-sm text-slate-300"
          />
          {available && (
            <label className="block">
              <input
                type="checkbox"
                checked={suggestions}
                onChange={(e) => setSuggestions(e.target.checked)}
              />{" "}
              Send the next photo to Gemini for optional suggestions
            </label>
          )}
          {preview && (
            <img
              src={preview}
              alt="Preview"
              className="mt-3 h-40 w-auto rounded-lg border border-slate-700 object-cover"
            />
          )}
        </div>

        {/* Map Picker */}
        <div>
          <label className="mb-2 block text-xs uppercase tracking-wide text-slate-500">
            Pick location on map
          </label>
          <div className="mb-3 flex justify-end">
            <button
              type="button"
              onClick={handleUseMyLocation}
              className="rounded-md bg-blue-500 px-3 py-1 text-sm font-medium text-white hover:bg-blue-400"
            >
              Use my location
            </button>
          </div>
          <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
            <MapPicker onSelect={handleMapSelect} userLocation={userLocation} />
            {area && (
              <p className="px-3 pb-3 text-sm text-teal-200" role="status">
                {area}
              </p>
            )}
          </div>
        </div>

        <details>
          <summary className="cursor-pointer text-sm text-teal-200">
            Enter coordinates manually
          </summary>
          <div className="flex gap-2 flex-wrap mt-3">
            {["lat", "lng"].map((k) => (
              <input
                key={k}
                type="number"
                step="any"
                className="min-w-0 w-36"
                placeholder={k === "lat" ? "Latitude" : "Longitude"}
                value={manual[k]}
                onChange={(e) => setManual({ ...manual, [k]: e.target.value })}
              />
            ))}
            <button
              type="button"
              className="soft"
              onClick={() => {
                if (
                  !manual.lat ||
                  !manual.lng ||
                  Math.abs(+manual.lat) > 90 ||
                  Math.abs(+manual.lng) > 180
                ) {
                  setError("Enter valid latitude and longitude.");
                  return;
                }
                setError("");
                setUserLocation({ lat: +manual.lat, lng: +manual.lng });
              }}
            >
              Set pin
            </button>
          </div>
        </details>
        {error && (
          <div
            role="alert"
            className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-sm text-rose-200"
          >
            {error}
          </div>
        )}

        {/* Submit */}
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={loading || analyzingFlag}
            className="inline-flex items-center justify-center rounded-lg bg-teal-500 px-5 py-2 text-sm font-semibold text-slate-900 transition hover:bg-teal-400 disabled:cursor-not-allowed disabled:bg-slate-600"
          >
            {loading ? "Submitting..." : "Submit Complaint"}
          </button>
        </div>
      </form>
    </div>
  );
};

export default ComplaintForm;
