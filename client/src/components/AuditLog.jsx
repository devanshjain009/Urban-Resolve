import { useState, useEffect } from "react";
import { ShieldAlert, RefreshCw } from "lucide-react";
import { apiService } from "../api/apiService";

export default function AuditLog() {
  const [flagged, setFlagged] = useState(false);
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let active = true;
    setError("");
    setRows(null);
    apiService
      .audit(flagged)
      .then((data) => {
        if (active) setRows(data);
      })
      .catch(() => {
        if (active) setError("Could not load the audit log.");
      });
    return () => {
      active = false;
    };
  }, [flagged, refresh]);
  return (
    <section className="glass">
      <div className="flex flex-wrap gap-3 items-center justify-between">
        <h2>Audit log</h2>
        <div className="flex gap-3 items-center">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={flagged}
              onChange={(event) => setFlagged(event.target.checked)}
            />
            Flagged only
          </label>
          <button
            type="button"
            className="icon"
            aria-label="Refresh audit log"
            onClick={() => setRefresh((n) => n + 1)}
          >
            <RefreshCw size={16} />
          </button>
        </div>
      </div>
      <p className="muted my-3">
        Latest 100 events. Flags indicate activity to review, including repeated
        login failures, rapid voting and blocked escalations.
      </p>
      {error ? (
        <p role="alert">{error}</p>
      ) : !rows ? (
        <p role="status">Loading events…</p>
      ) : !rows.length ? (
        <p>No matching events.</p>
      ) : (
        rows.map((row) => (
          <article
            key={row._id}
            className="py-3 border-t border-slate-700 flex justify-between items-start gap-4 flex-wrap text-sm"
          >
            <div>
              <strong className="flex gap-2 items-center">
                {row.flag && (
                  <span className="text-amber-300 flex gap-1 items-center">
                    <ShieldAlert size={17} />
                    Review
                  </span>
                )}
                {row.action.replace(/[._]/g, " ")}
              </strong>
              <p>
                {row.actor?.fullName || row.role} · {row.city || "Platform"}
              </p>
              {row.target && (
                <p className="muted break-all">Reference {row.target}</p>
              )}
            </div>
            <time className="muted" dateTime={row.at}>
              {new Date(row.at).toLocaleString("en-IN")}
            </time>
          </article>
        ))
      )}
    </section>
  );
}
