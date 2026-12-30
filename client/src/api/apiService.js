// client/src/api/apiService.js
import axios from "axios";

const API_BASE_URL = "/api";

const api = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
});

api.interceptors.response.use(
  (r) => r,
  (err) => {
    if (err.response?.status === 401)
      window.dispatchEvent(new Event("session-ended"));
    return Promise.reject(err);
  },
);
/**
 * Helper: strip empty query params
 */
const cleanParams = (params = {}) =>
  Object.fromEntries(
    Object.entries(params || {}).filter(
      ([, v]) => v !== "" && v !== null && v !== undefined,
    ),
  );

export const apiService = {
  // ===========================
  // AUTH
  // ===========================
  authOptions: async (signal) =>
    (await api.get("/auth/options", { signal })).data,
  authenticate: async (action, data) =>
    (await api.post("/auth/" + action, data, { timeout: 40000 })).data,
  audit: async (flagged) =>
    (await api.get("/audit", { params: { flagged } })).data,
  locate: async (coordinates) =>
    (await api.post("/complaints/locate", { coordinates })).data,
  citySuggestions: async () =>
    (await api.get("/public/cities?include=places", { timeout: 10000 })).data,
  cities: async () =>
    (await api.get("/public/cities", { timeout: 10000 })).data,
  detectCity: async (coordinates, signal) =>
    (
      await api.post(
        "/public/cities/detect",
        { coordinates },
        { timeout: 10000, signal },
      )
    ).data,
  posts: async (city) =>
    (await api.get("/staff/posts", { params: { city } })).data,
  addOfficer: async (data) => (await api.post("/staff", data)).data,
  feed: async (page) =>
    (await api.get("/complaints/feed", { params: { page } })).data,
  comment: async (id, text) =>
    (await api.post("/complaints/" + id + "/comments", { text })).data,
  getCurrentUser: async (signal) => {
    const res = await api.get("/auth/session", { signal, timeout: 15000 });
    // A hosting provider's startup page can be HTML even with HTTP 200.
    if (res.data !== null && !res.data?.role)
      throw new Error("Session service is starting");
    return res.data;
  },

  logout: () => api.post("/auth/logout"),
  verifyComplaint: (id, action, notes) =>
    api.patch("/complaints/" + id + "/verify", { action, notes }),
  getComplaints: async (params = {}) => {
    const res = await api.get("/complaints", { params: cleanParams(params) });
    return res.data;
  },

  // Fetch single complaint
  getComplaintById: async (id) => {
    const res = await api.get(`/complaints/${id}`);
    return res.data;
  },

  // Check duplicates
  checkDuplicates: async (formDataObj) => {
    const res = await api.post("/complaints/check-duplicates", formDataObj);
    return res.data;
  },

  // Support an existing complaint
  supportComplaint: async (id) => {
    const res = await api.post(`/complaints/${id}/support`, null, {
      timeout: 15000,
    });
    return res.data;
  },

  // Create complaint — builds FormData automatically if an image is present
  createComplaint: async (formDataObj, imageFile) => {
    // If already FormData, send it through
    const fd = new FormData();
    if (formDataObj && typeof formDataObj === "object") {
      Object.entries(formDataObj).forEach(([k, v]) => {
        if (k === "location" && typeof v === "object") {
          fd.append(k, JSON.stringify(v));
        } else if (
          k === "attachments" &&
          (Array.isArray(v) || typeof v === "object")
        ) {
          fd.append(k, JSON.stringify(v));
        } else if (v !== undefined && v !== null) {
          fd.append(k, v);
        }
      });
    }
    if (imageFile) fd.append("image", imageFile);
    const res = await api.post("/complaints", fd, {
      headers: { "Content-Type": "multipart/form-data" },
    });
    return res.data;
  },

  // Analyze image using Gemini
  analyzeImage: async (imageFile) => {
    const fd = new FormData();
    fd.append("image", imageFile);
    const res = await api.post("/complaints/analyze-image", fd, {
      headers: { "Content-Type": "multipart/form-data" },
    });
    return res.data;
  },

  // Update status (patch)
  updateComplaintStatus: async (id, data) => {
    const res = await api.patch(`/complaints/${id}/status`, data);
    return res.data;
  },

  // Assign complaint to staff (admin)
  assignComplaint: async (id, staffId) => {
    const res = await api.patch(`/complaints/${id}/assign`, { staffId });
    return res.data;
  },

  // Stats for admin (returns whatever server responds)
  getComplaintStats: async (params = {}) => {
    const res = await api.get("/complaints/stats", {
      params: cleanParams(params),
    });
    return res.data;
  },

  // Export CSV (returns Blob)
  exportComplaintsCsv: async (params = {}) => {
    const res = await api.get("/complaints/export", {
      params: cleanParams(params),
      responseType: "blob",
    });
    return res.data;
  },

  // ===========================
  // STAFF
  // ===========================
  // Get staff members list
  getStaffMembers: async (params = {}) => {
    const res = await api.get("/staff", { params: cleanParams(params) });
    return res.data;
  },

  // ===========================
  // NOTIFICATIONS
  // ===========================
  getNotifications: async () => {
    const res = await api.get("/notifications");
    return res.data;
  },

  markNotificationsAsRead: async () => {
    const res = await api.patch("/notifications/read");
    return res.data;
  },

  // ===========================
  // TRANSPARENCY / PUBLIC
  // ===========================
  getPublicSummary: async () => {
    const res = await api.get("/public/summary");
    return res.data;
  },
};
