import AuditLog from "../../components/AuditLog";
import OfficerRoster from "../../components/OfficerRoster";
import React, { useState } from "react";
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

  const [activeTab, setActiveTab] = useState("complaints");
  const [failure, fail] = useState("");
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
      <DashboardHeader
        title="Admin Portal"
        subtitle="Route reports and manage the municipal duty roster."
        onExport={handleExport}
      />
      {/* Tabs */}
      <div className="flex flex-wrap gap-4 border-b border-slate-800 pb-2">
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
          onClick={() => setActiveTab("officers")}
          className={`pb-2 px-4 text-sm font-bold border-b-2 transition-all flex items-center gap-2 ${
            activeTab === "officers"
              ? "border-teal-400 text-teal-300"
              : "border-transparent text-slate-400 hover:text-white"
          }`}
        >
          Officers
        </button>
        <button
          onClick={() => setActiveTab("audit")}
          className={
            "pb-2 px-4 text-sm font-bold border-b-2 " +
            (activeTab === "audit"
              ? "border-teal-400 text-teal-300"
              : "border-transparent text-slate-400 hover:text-white")
          }
        >
          Audit log
        </button>
      </div>
      {activeTab === "audit" ? (
        <AuditLog />
      ) : activeTab === "complaints" ? (
        <>
          <DashboardFilters
            filters={filters}
            onFilterChange={handleFilterChange}
            onReset={handleResetFilters}
            user={user}
            availableFilters={[
              "status",
              "priority",
              "type",
              ...(!user.city ? ["city"] : []),
              "search",
            ]}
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
        <OfficerRoster user={user} staff={staffMembers} refresh={refreshData} />
      )}{" "}
    </div>
  );
};
export default AdminDashboard;
