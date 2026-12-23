import React, { useState, useEffect } from "react";
import useDashboardData from "../../hooks/useDashboardData";
import { apiService } from "../../api/apiService";
import ComplaintTable from "../../components/complaints/ComplaintTable";
import DashboardHeader from "../../components/dashboard/DashboardHeader";
import DashboardStats from "../../components/dashboard/DashboardStats";
import DashboardFilters from "../../components/dashboard/DashboardFilters";
import Pagination from "../../components/Pagination";

const defaultFilters = {
  status: "",
  priority: "",
  type: "",
  city: "",
  search: "",
};

const AdminDashboard = () => {
  const {
    user,
    filters,
    setFilters,
    complaints,
    stats,
    staffMembers,
    loading,
    error,
    refreshData,
    page,
    totalPages,
    setPage,
  } = useDashboardData(defaultFilters);

  const [activeTab, setActiveTab] = useState("complaints"); // 'complaints' | 'pendingBuilders'
  const [pendingBuilders, setPendingBuilders] = useState([]);
  const [buildersLoading, setBuildersLoading] = useState(false);
  const [failure, fail] = useState("");
  const [actionMsg, setActionMsg] = useState("");

  const fetchPendingBuilders = async () => {
    try {
      setBuildersLoading(true);
      const res = await apiService.getPendingBuilders();
      setPendingBuilders(res.builders || []);
    } catch (err) {
      fail(err.message);
    } finally {
      setBuildersLoading(false);
    }
  };

  useEffect(() => {
    fetchPendingBuilders();
  }, []);

  const handleFilterChange = (e) => {
    const { name, value } = e.target;
    setFilters((prev) => ({ ...prev, [name]: value }));
  };

  const handleResetFilters = () => {
    setFilters({ ...defaultFilters, city: user?.city || "" });
  };

  const handleStatusChange = async (id, status) => {
    try {
      await apiService.updateComplaintStatus(id, { status });
      refreshData();
    } catch (err) {
      fail(err.response?.data?.message || "Unable to change status");
    }
  };

  const handleAssign = async (complaintId, staffId) => {
    try {
      await apiService.assignComplaint(complaintId, staffId);
      refreshData();
    } catch (err) {
      console.error("Failed to assign complaint", err);
      const errorMessage =
        err.response?.data?.message ||
        err.message ||
        "An unknown error occurred.";
      fail(`Error: ${errorMessage}`);
    }
  };

  const handleApproveBuilder = async (id) => {
    try {
      setActionMsg("");
      const res = await apiService.approveBuilder(id);
      setActionMsg(res.message);
      fetchPendingBuilders();
      refreshData();
    } catch (err) {
      console.error(err);
      fail(err.response?.data?.message || "Failed to approve builder");
    }
  };

  const handleRejectBuilder = async (id) => {
    try {
      setActionMsg("");
      const res = await apiService.rejectBuilder(id);
      setActionMsg(res.message);
      fetchPendingBuilders();
      refreshData();
    } catch (err) {
      console.error(err);
      fail(err.response?.data?.message || "Failed to reject builder");
    }
  };

  const handleExport = async () => {
    try {
      const blob = await apiService.exportComplaintsCsv(filters);
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `complaints-admin-${Date.now()}.csv`;
      link.click();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      fail(
        err.response?.status === 404
          ? "No matching reports to export."
          : "Export unavailable.",
      );
    }
  };

  return (
    <div className="space-y-6">
      {failure && <p role="alert">{failure}</p>}
      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-200">
          {error}
        </div>
      )}

      {actionMsg && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/40 p-4 text-sm text-emerald-200">
          {actionMsg}
        </div>
      )}

      <DashboardHeader
        title="Admin Portal"
        subtitle="Manage municipal complaints and approve Builder/Contractor applications."
        onExport={handleExport}
      />

      {/* Tabs */}
      <div className="flex gap-4 border-b border-slate-800 pb-2">
        <button
          onClick={() => setActiveTab("complaints")}
          className={`pb-2 px-4 text-sm font-bold border-b-2 transition-all ${
            activeTab === "complaints"
              ? "border-teal-400 text-teal-300"
              : "border-transparent text-slate-400 hover:text-white"
          }`}
        >
          Municipal Complaints
        </button>
        <button
          onClick={() => setActiveTab("pendingBuilders")}
          className={`pb-2 px-4 text-sm font-bold border-b-2 transition-all flex items-center gap-2 ${
            activeTab === "pendingBuilders"
              ? "border-teal-400 text-teal-300"
              : "border-transparent text-slate-400 hover:text-white"
          }`}
        >
          Builder Approvals
          {pendingBuilders.length > 0 && (
            <span className="rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 text-xs px-2 py-0.5 font-bold">
              {pendingBuilders.length} Pending
            </span>
          )}
        </button>
      </div>

      {activeTab === "complaints" ? (
        <>
          <DashboardFilters
            filters={filters}
            onFilterChange={handleFilterChange}
            onReset={handleResetFilters}
            user={user}
            availableFilters={["status", "priority", "type", "city", "search"]}
          />

          {stats && <DashboardStats stats={stats} />}

          <section className="rounded-xl border border-slate-800 bg-slate-900/40 p-0">
            <ComplaintTable
              complaints={complaints}
              loading={loading}
              error={error}
              onStatusChange={handleStatusChange}
              onAssign={handleAssign}
              showActions
              staffOptions={staffMembers}
            />
            <Pagination
              page={page}
              totalPages={totalPages}
              onPageChange={setPage}
            />
          </section>
        </>
      ) : (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-white">
              Pending Builder & Contractor Applications
            </h2>
            <button
              onClick={fetchPendingBuilders}
              className="text-xs text-teal-400 hover:underline cursor-pointer"
            >
              Refresh List
            </button>
          </div>

          {buildersLoading ? (
            <div className="p-8 text-center text-slate-400 text-sm">
              Loading pending applications...
            </div>
          ) : pendingBuilders.length === 0 ? (
            <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-8 text-center text-slate-400">
              No pending Builder applications requiring verification.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {pendingBuilders.map((builder) => (
                <div
                  key={builder._id}
                  className="glass-card rounded-2xl p-6 border border-slate-800 bg-slate-900/60 space-y-4 flex flex-col justify-between"
                >
                  <div className="space-y-2">
                    <div className="flex justify-between items-start">
                      <div>
                        <h3 className="text-lg font-bold text-white">
                          {builder.companyName || builder.fullName}
                        </h3>
                        <p className="text-xs text-slate-400">
                          Contact: {builder.fullName}
                        </p>
                      </div>
                      <span className="px-2 py-1 rounded bg-amber-500/20 text-amber-300 text-xs font-bold border border-amber-500/30 uppercase">
                        PENDING
                      </span>
                    </div>

                    <div className="text-xs text-slate-300 space-y-1 pt-2 border-t border-slate-800/80">
                      <div>
                        <strong>City:</strong> {builder.city || "N/A"}
                      </div>
                      <div>
                        <strong>Email:</strong> {builder.email}
                      </div>
                      <div>
                        <strong>Phone:</strong> {builder.contactPhone || "N/A"}
                      </div>
                      <div>
                        <strong>Experience:</strong>{" "}
                        {builder.experienceYears || 0} years
                      </div>
                      {builder.categories && builder.categories.length > 0 && (
                        <div>
                          <strong>Categories:</strong>{" "}
                          <div className="flex flex-wrap gap-1 mt-1">
                            {builder.categories.map((cat) => (
                              <span
                                key={cat}
                                className="bg-slate-800 text-teal-300 px-2 py-0.5 rounded text-[10px] border border-slate-700"
                              >
                                {cat}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    {builder.certificate ? (
                      <div className="pt-2">
                        <a
                          href={
                            /^\/uploads\/certificates\/[a-f0-9]{24}$/.test(
                              builder.certificate,
                            )
                              ? builder.certificate
                              : undefined
                          }
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 text-xs text-teal-400 hover:text-teal-300 underline font-semibold"
                        >
                          View Uploaded License / Certificate
                        </a>
                      </div>
                    ) : (
                      <div className="text-xs text-slate-500 italic pt-2">
                        No certificate document uploaded
                      </div>
                    )}
                  </div>

                  <div className="flex gap-2 pt-4 border-t border-slate-800">
                    <button
                      onClick={() => handleApproveBuilder(builder._id)}
                      className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-slate-950 font-bold py-2 rounded-xl text-xs transition cursor-pointer"
                    >
                      Approve Builder
                    </button>
                    <button
                      onClick={() => handleRejectBuilder(builder._id)}
                      className="flex-1 bg-rose-950/80 border border-rose-700/60 text-rose-300 hover:bg-rose-900 font-bold py-2 rounded-xl text-xs transition cursor-pointer"
                    >
                      Reject Application
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
};

export default AdminDashboard;
