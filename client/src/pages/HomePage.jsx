import React, { useEffect, useState, lazy, Suspense } from "react";
import { Link } from "react-router-dom";
import {
  ArrowUpRight,
  Plus,
  MapPin,
  CheckCheck,
  Clock3,
  Layers3,
  RefreshCw,
  Inbox,
  Map as MapIcon,
  ListFilter,
  ArrowRight,
  Activity,
} from "lucide-react";
import { apiService } from "../api/apiService";
import { useUser } from "../context/shared";
import Skyline from "../components/Skyline";
const CityMap = lazy(() => import("../MapComponent"));
const pretty = (s) => s.replaceAll("_", " ").toLowerCase();
export default function Home({ details = false }) {
  const { user, loading } = useUser();
  const [data, setData] = useState(null),
    [busy, setBusy] = useState(true),
    [error, setError] = useState(false),
    [key, reload] = useState(0);
  const [filter, select] = useState("All"),
    [map, showMap] = useState(false);
  useEffect(() => {
    if (loading) return;
    let active = true;
    async function load() {
      try {
        const summary = await apiService.getPublicSummary();
        if (active) {
          setData(summary);
          setError(false);
        }
      } catch {
        if (active) setError(true);
      } finally {
        if (active) setBusy(false);
      }
    }
    load();
    const timer = setInterval(load, 60000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [key, loading]);
  const counts = data?.statusCounts || {};
  const closed = (counts.RESOLVED || 0) + (counts.COMPLETED || 0);
  const rows = (data?.recentComplaints || []).filter(
    (row) =>
      filter === "All" ||
      (filter === "Resolved") ===
        ["RESOLVED", "COMPLETED"].includes(row.status),
  );
  const staff = user && user.role !== "User";
  return (
    <>
      {details ? (
        <div className="heading">
          <small>PUBLIC DASHBOARD</small>
          <h1>City transparency</h1>
          <p>
            Public reports across all municipalities. Locations are approximate.
          </p>
        </div>
      ) : (
        <section className="hero">
          <Skyline />
          <div className="heroCopy">
            <div className="eyebrow">
              <span /> COMMUNITY REPORTING
            </div>
            <h1>
              Your city.
              <br />
              <em>Your voice.</em>
            </h1>
            <p>
              Report a local issue, follow its progress and see what’s getting
              fixed across your city.
            </p>
            <div className="buttons">
              <Link className="primary" to={staff ? "/dashboard" : "/report"}>
                {staff ? <Layers3 size={20} /> : <Plus size={21} />}
                {staff ? "My dashboard" : "Report an issue"}
              </Link>
              <Link className="soft" to="/transparency">
                View city data <ArrowUpRight size={17} />
              </Link>
            </div>
          </div>
        </section>
      )}
      <div className="sectionTitle">
        <h2>{details ? "Report summary" : "Public overview"}</h2>
        <button
          className="refresh"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            reload(key + 1);
          }}
        >
          <RefreshCw size={14} className={busy ? "animate-spin" : ""} />
          {busy ? "Updating" : error ? "Retry" : "Refresh"}
        </button>
      </div>
      {error && (
        <p role="alert">
          {data
            ? "Showing the last available figures."
            : "City data is unavailable. Please retry."}
        </p>
      )}
      <section className="stats">
        {[
          [Layers3, "Public reports", data?.totals],
          [Activity, "In progress", data ? counts.IN_PROGRESS || 0 : null],
          [CheckCheck, "Resolved", data ? closed : null],
          [
            Clock3,
            "Avg. resolution",
            data?.averageResolutionHours == null
              ? null
              : data.averageResolutionHours + " h",
          ],
        ].map((metric) => {
          const [Icon, label, value] = metric;
          return (
            <div key={label} className="glass stat">
              <i>
                <Icon size={22} />
              </i>
              <div>
                <p>{label}</p>
                <strong>{value ?? "—"}</strong>
              </div>
            </div>
          );
        })}
      </section>
      {details && data && (
        <section className="glass breakdown">
          <h2>Report status</h2>
          {data.totals ? (
            <>
              {Object.entries(counts).map(([name, n]) => (
                <div key={name}>
                  <span>{pretty(name)}</span>
                  <progress max={data.totals} value={n} />
                  <b>{n}</b>
                </div>
              ))}
              <p>
                {data.resolvedRate}% resolved · {data.overdueCount} overdue
              </p>
            </>
          ) : (
            <p>
              No reports yet. Resolution time will appear after a report is
              completed.
            </p>
          )}
        </section>
      )}
      <section className="glass feed">
        <div className="sectionTitle">
          <h2>{map ? "Report map" : "Recent reports"}</h2>
          <div className="switch">
            {[
              [false, ListFilter, "List"],
              [true, MapIcon, "Map"],
            ].map((item) => {
              const [v, Icon, label] = item;
              return (
                <button
                  key={label}
                  aria-pressed={v === map}
                  onClick={() => showMap(v)}
                >
                  <Icon size={16} />
                  {label}
                </button>
              );
            })}
          </div>
        </div>
        {map ? (
          <Suspense fallback={<p>Loading map…</p>}>
            <CityMap key={key + ":" + data?.totals} />
          </Suspense>
        ) : (
          <>
            {data?.totals > 0 && (
              <div className="filters">
                {["All", "Active", "Resolved"].map((f) => (
                  <button
                    key={f}
                    aria-pressed={filter === f}
                    onClick={() => select(f)}
                  >
                    {f}
                  </button>
                ))}
              </div>
            )}
            {rows.map((r, i) => (
              <div className="entry" key={r.createdAt + i}>
                <i>
                  <MapPin size={18} />
                </i>
                <div>
                  <b>{r.type}</b>
                  <p>
                    {r.location?.city} ·{" "}
                    {new Date(r.createdAt).toLocaleDateString("en-IN", {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    })}
                  </p>
                </div>
                <span className={"badge " + r.status}>{pretty(r.status)}</span>
              </div>
            ))}
            {!rows.length && (
              <div className="empty">
                <i>
                  <Inbox size={25} />
                </i>
                <div>
                  <b>
                    {busy
                      ? "Loading reports…"
                      : !data
                        ? "Reports unavailable"
                        : data.totals
                          ? "No matching recent reports"
                          : "No reports yet"}
                  </b>
                  <p>
                    {data && !data.totals
                      ? "The first report will appear here once submitted."
                      : data
                        ? "Try a different filter."
                        : ""}
                  </p>
                </div>
                {data && !data.totals && !staff && (
                  <Link to="/report">
                    Report an issue <ArrowRight size={16} />
                  </Link>
                )}
              </div>
            )}
          </>
        )}
      </section>
    </>
  );
}
