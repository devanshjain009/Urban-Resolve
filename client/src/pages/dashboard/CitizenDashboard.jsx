import React, { useState } from "react";
import { Link } from "react-router-dom";
import { Plus, ChevronDown } from "lucide-react";
import useDashboardData from "../../hooks/useDashboardData";
import { apiService } from "../../api/apiService";
import Pagination from "../../components/Pagination";
export default function CitizenDashboard() {
  const {
    complaints,
    loading,
    error,
    refreshData,
    filters,
    setFilters,
    page,
    totalPages,
    setPage,
  } = useDashboardData({ status: "" });
  const [busy, setBusy] = useState(false),
    [notice, setNotice] = useState("");
  async function verify(id, action) {
    setBusy(true);
    setNotice("");
    try {
      await apiService.verifyComplaint(id, action);
      refreshData();
    } catch {
      setNotice("Unable to update this report. Refresh and try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="sectionTitle">
        <h1>My reports</h1>
        <Link className="primary" to="/report">
          <Plus size={17} />
          New report
        </Link>
      </div>
      <section className="glass">
        <select
          aria-label="Filter reports"
          value={filters.status}
          onChange={(e) => setFilters({ status: e.target.value })}
        >
          <option value="">All reports</option>
          {["OPEN", "IN_PROGRESS", "ESCALATED", "COMPLETED", "RESOLVED"].map(
            (status) => (
              <option value={status} key={status}>
                {status === "COMPLETED"
                  ? "Awaiting your review"
                  : status.replaceAll("_", " ").toLowerCase()}
              </option>
            ),
          )}
        </select>
        {(error || notice) && <p role="alert">{error || notice}</p>}
        {loading ? (
          <p className="py-6">Loading reports…</p>
        ) : !error && !complaints.length ? (
          <p className="py-6 muted">
            {filters.status
              ? "No reports match this filter."
              : "Your submitted reports will appear here."}
          </p>
        ) : (
          complaints.map((c) => (
            <details key={c._id} open={c.status === "COMPLETED"}>
              <summary>
                <ChevronDown size={18} />
                <strong>{c.title}</strong>
                <span className={"badge " + c.status}>
                  {c.status === "COMPLETED"
                    ? "Review fix"
                    : c.status.replaceAll("_", " ").toLowerCase()}
                </span>
              </summary>
              <p className="muted">
                {c.type} · {c.location?.city} ·{" "}
                {new Date(c.createdAt).toLocaleDateString("en-IN")}
              </p>
              <p>{c.description}</p>
              {c.attachments
                ?.filter((a) => /^\/uploads\/complaints\/[a-f0-9]{24}$/.test(a))
                .map((a) => (
                  <a className="text-teal-200" key={a} href={a} download>
                    Download photo
                  </a>
                ))}
              <p>Assigned to {c.assignedTo?.fullName || "no team yet"}</p>
              {c.statusHistory?.map((h, i) => (
                <p className="muted" key={i}>
                  {new Date(h.updatedAt).toLocaleString()} ·{" "}
                  {h.status.replaceAll("_", " ")}
                </p>
              ))}
              {c.status === "COMPLETED" && (
                <div className="buttons flex-wrap">
                  <button
                    disabled={busy}
                    className="primary"
                    onClick={() => verify(c._id, "CONFIRM")}
                  >
                    Confirm fix
                  </button>
                  <button
                    className="soft"
                    disabled={busy}
                    onClick={() => verify(c._id, "REJECT")}
                  >
                    Still unresolved
                  </button>
                </div>
              )}
            </details>
          ))
        )}
        <Pagination
          page={page}
          totalPages={totalPages}
          onPageChange={setPage}
        />
      </section>
    </>
  );
}
