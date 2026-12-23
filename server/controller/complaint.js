const { upload, saveWithFile } = require("../middleware/files");
const literal = (value, exact = false) =>
  new RegExp(
    (exact ? "^" : "") +
      value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") +
      (exact ? "$" : ""),
    "i",
  );
function validReport({ title, description, type, location }) {
  const coords = location?.coordinates?.coordinates;
  return (
    [title, description, type, location?.city].every(
      (v) => typeof v === "string" && v.trim(),
    ) &&
    title.length <= 150 &&
    description.length <= 4000 &&
    location.city.length <= 100 &&
    Array.isArray(coords) &&
    coords.length === 2 &&
    coords.every(Number.isFinite) &&
    Math.abs(coords[0]) <= 180 &&
    Math.abs(coords[1]) <= 90
  );
}
const mongoose = require("mongoose");
const { Complaint } = require("../models/Complaint");
const User = require("../models/user.model");
const { createNotification } = require("./notification.controller");
const { SimpleTfIdf, getDistanceInMeters } = require("../utils/similarity");
const geminiService = require("../services/geminiService");

const typeToProfessionMap = {
  // ⚡ Electrical
  Electricity: "Electrician",
  "Electric Shortage": "Electrician",
  "Power Outage": "Electrician",
  "Faulty Wiring": "Electrician",
  "Street Light Failure": "Electrician",
  Lighting: "Electrician",

  // 💧 Plumbing
  "Water Leakage": "Plumber",
  "Broken Pipe": "Plumber",
  "Clogged Drain": "Plumber",

  // 🗑️ Cleaning
  Garbage: "Cleaner",
  "Waste Management": "Cleaner",
  "Recycling Issue": "Cleaner",
  "Public Restroom Issue": "Cleaner",
  "Street Cleaning": "Cleaner",
  "Garbage Collection": "Cleaner",
  "Uncollected Debris": "Cleaner",

  // 🛣️ Roads
  "Road Damage": "Road Worker",
  Potholes: "Road Worker",
  "Road Blockage": "Road Worker",

  // 🌳 Parks
  "Tree Damage": "Gardener",
  "Park Maintenance": "Gardener",
  "Fallen Tree": "Gardener",

  // 🚗 Traffic
  "Abandoned Vehicle": "Traffic Officer",
  "Traffic Signal Issue": "Traffic Officer",
  "Illegal Parking": "Traffic Officer",
};

exports.uploadComplaintImage = upload("image");
// Helper function to check nearby duplicate complaints
async function getNearbyDuplicates({ title, description, type, location }) {
  if (!location) return [];

  let coordinates = location.coordinates?.coordinates;
  let longitude, latitude;
  if (coordinates && coordinates.length === 2) {
    [longitude, latitude] = coordinates;
  } else if (location.longitude && location.latitude) {
    longitude = location.longitude;
    latitude = location.latitude;
  }

  const activeStatuses = ["OPEN", "IN_PROGRESS", "ESCALATED"];
  const query = { status: { $in: activeStatuses } };

  if (location.city) {
    query["location.city"] = literal(location.city.trim(), true);
  }

  query["location.coordinates"] = {
    $near: {
      $geometry: { type: "Point", coordinates: [longitude, latitude] },
      $maxDistance: 1000,
    },
  };
  const candidates = await Complaint.find(query).limit(100).lean();
  if (!candidates || candidates.length === 0) return [];

  const queryText = `${title || ""} ${description || ""}`;
  const candidateTexts = candidates.map(
    (c) => `${c.title || ""} ${c.description || ""}`,
  );
  const tfidf = new SimpleTfIdf([...candidateTexts, queryText]);
  const queryVector = tfidf.vectorize(queryText);

  const matched = [];
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    const cCoords = c.location?.coordinates?.coordinates;
    let dist = Infinity;
    if (
      cCoords &&
      cCoords.length === 2 &&
      latitude != null &&
      longitude != null
    ) {
      dist = getDistanceInMeters(latitude, longitude, cCoords[1], cCoords[0]);
    }

    const candidateVector = tfidf.vectorize(candidateTexts[i]);
    const similarity = tfidf.cosineSimilarity(queryVector, candidateVector);
    const sameType =
      c.type && type && c.type.toLowerCase() === type.toLowerCase();

    // Flag as duplicate if:
    // 1) within 500 meters and same type
    // 2) within 150 meters regardless of type
    // 3) text similarity >= 0.30 and within 1000 meters
    if (
      (dist <= 500 && sameType) ||
      dist <= 150 ||
      (similarity >= 0.3 && dist <= 1000)
    ) {
      matched.push({
        id: c._id,
        title: c.type,

        type: c.type,
        status: c.status,
        distanceMeters: Math.round(dist / 100) * 100,
        distance:
          dist < 100
            ? "Under 100 m"
            : `About ${Math.round(dist / 100) * 100} m`,
        similarity: parseFloat(similarity.toFixed(2)),
        supporters: c.supporters ? c.supporters.length : 0,
      });
    }
  }

  matched.sort(
    (a, b) =>
      a.distanceMeters - b.distanceMeters || b.similarity - a.similarity,
  );
  return matched.slice(0, 5);
}

exports.createComplaint = async (req, res) => {
  try {
    let { title, description, type, priority, location, confirmDuplicate } =
      req.body;

    if (!title || !description) {
      return res
        .status(400)
        .json({ message: "Title and description are required." });
    }

    // 🗺️ Parse location if sent as JSON string
    if (typeof location === "string") {
      try {
        location = JSON.parse(location);
      } catch (err) {
        location = {};
      }
    }

    if (
      !validReport({ title, description, type, location }) ||
      !Complaint.schema.path("type").enumValues.includes(type) ||
      (priority &&
        !Complaint.schema.path("priority").enumValues.includes(priority))
    )
      return res
        .status(400)
        .json({ message: "Check report details, category and location." });

    const isConfirmed =
      confirmDuplicate === true || confirmDuplicate === "true";
    if (!isConfirmed) {
      const duplicates = await getNearbyDuplicates({
        title,
        description,
        type,
        location,
      });
      if (duplicates.length > 0) {
        return res.status(409).json({
          message: "Potential duplicate complaint found nearby.",
          isDuplicateWarning: true,
          duplicates,
        });
      }
    }

    // 🧩 Find matching staff automatically
    let assignedStaff = null;
    if (type && location?.city) {
      const expectedProfession = typeToProfessionMap[type];
      if (expectedProfession) {
        assignedStaff = await User.findOne({
          role: "Staff",
          approvalStatus: "APPROVED",
          profession: expectedProfession,
          city: location.city,
        });
      }
    }

    const complaint = new Complaint({
      title,
      description,
      type,
      priority: priority || "LOW",
      location,
      reporter: req.user._id,
      assignedTo: assignedStaff ? assignedStaff._id : null,
      status: assignedStaff ? "IN_PROGRESS" : "OPEN",
      statusHistory: [
        {
          status: assignedStaff ? "IN_PROGRESS" : "OPEN",
          updatedBy: req.user._id,
          notes: assignedStaff
            ? "Auto-assigned to matching staff"
            : "Complaint created",
        },
      ],
    });

    await saveWithFile(complaint, req.file, "complaints");
    // Emit a real-time event
    req.io.emit("newComplaint");

    res.status(201).json({
      message: assignedStaff
        ? `Complaint auto-assigned to ${assignedStaff.fullName} (${assignedStaff.profession})`
        : "Complaint created successfully (awaiting staff assignment)",
      complaint,
    });
  } catch (error) {
    res.status(500).json({ message: "Failed to create complaint" });
  }
};

const buildComplaintsQuery = (user, queryParams) => {
  const query = {};
  const { status, priority, type, city, search } = queryParams;

  // 1. Role-based base query
  switch (user.role?.toLowerCase()) {
    case "admin":
      if (user.city) {
        query["location.city"] = literal(user.city, true);
      }
      break;
    case "builder":
    case "staff":
      query.assignedTo = new mongoose.Types.ObjectId(user._id.toString());
      break;
    case "citizen":
    case "user":
      query.reporter = user._id;
      break;
  }

  // 2. Apply additional filters from query parameters
  if (status) {
    const s = status.trim().toUpperCase();
    if (s === "PENDING") {
      query.status = { $in: ["OPEN", "IN_PROGRESS"] };
    } else {
      query.status = literal(s, true);
    }
  }
  if (priority) query.priority = literal(priority);
  if (type) query.type = literal(type);
  // Admins can filter by any city, overriding their default user.city filter
  if (user.role?.toLowerCase() === "admin" && city !== undefined) {
    if (city.trim() === "") {
      delete query["location.city"];
    } else {
      query["location.city"] = literal(city.trim());
    }
  }

  if (search) {
    query.$or = [{ title: literal(search) }, { description: literal(search) }];
  }

  return query;
};

exports.getComplaints = async (req, res) => {
  try {
    const page = Math.min(10000, Math.max(1, parseInt(req.query.page) || 1));
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 10));
    const skip = (page - 1) * limit;

    const query = buildComplaintsQuery(req.user, req.query);
    const totalComplaints = await Complaint.countDocuments(query);
    const complaints = await Complaint.find(query)
      .populate("assignedTo", "fullName profession city")
      .populate("reporter", "fullName city")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit);

    res.status(200).json({
      complaints,
      page,
      totalPages: Math.ceil(totalComplaints / limit),
      totalComplaints,
    });
  } catch (error) {
    res.status(500).json({ message: "Server error" });
  }
};

exports.getComplaintStats = async (req, res) => {
  try {
    const query = buildComplaintsQuery(req.user, req.query);

    const total = await Complaint.countDocuments(query);
    const open = await Complaint.countDocuments({
      ...query,
      status: /^OPEN$/i,
    });
    const inProgress = await Complaint.countDocuments({
      ...query,
      status: /^IN_PROGRESS$/i,
    });
    const completed = await Complaint.countDocuments({
      ...query,
      status: { $in: ["RESOLVED", "COMPLETED"] },
    });
    const overdue = await Complaint.countDocuments({
      ...query,
      dueAt: { $lt: new Date() },
      status: { $nin: ["RESOLVED", "COMPLETED"] },
    });

    const escalated = await Complaint.countDocuments({
      ...query,
      status: "ESCALATED",
    });
    res
      .status(200)
      .json({ total, open, inProgress, completed, overdue, escalated });
  } catch (error) {
    res.status(500).json({ message: "Failed to load complaint stats" });
  }
};

exports.getComplaintById = async (req, res) => {
  try {
    const complaint = await Complaint.findById(req.params.id)
      .populate("reporter", "fullName city")
      .populate("assignedTo", "fullName profession city");

    if (!complaint)
      return res.status(404).json({ message: "Complaint not found" });

    // Access control
    if (
      req.user.role === "User" &&
      !complaint.reporter?._id?.equals(req.user._id)
    ) {
      return res.status(403).json({ message: "Access denied" });
    }

    if (
      ["Builder", "Staff"].includes(req.user.role) &&
      !complaint.assignedTo?._id?.equals(req.user._id)
    ) {
      return res
        .status(403)
        .json({ message: "You can only access your assigned complaints" });
    }

    res.json(complaint);
  } catch (error) {
    res.status(500).json({ message: "Failed to fetch complaint" });
  }
};

exports.assignComplaint = async (req, res) => {
  try {
    const { staffId, notes } = req.body;
    const complaint = await Complaint.findById(req.params.id);

    if (!complaint)
      return res.status(404).json({ message: "Complaint not found" });

    if (!mongoose.isObjectIdOrHexString(staffId)) return res.sendStatus(400);
    const staff = await User.findById(staffId);
    if (!staff || (staff.role !== "Staff" && staff.role !== "Builder"))
      return res
        .status(400)
        .json({ message: "Invalid Builder / Contractor selected" });

    if (staff.role === "Builder" && staff.approvalStatus !== "APPROVED") {
      return res.status(400).json({
        message: "Selected Builder has not been approved by Admin yet.",
      });
    }

    // Ensure same city
    if (
      complaint.location?.city &&
      staff.city?.toLowerCase() !== complaint.location.city?.toLowerCase()
    ) {
      return res.status(400).json({
        message: `Staff must be in the same city (${complaint.location.city}) as the complaint.`,
      });
    }

    // Admin has the authority to assign any complaint to any staff member, so we bypass strict profession matching.

    complaint.resolvedAt = undefined;
    complaint.assignedTo = staff._id;

    // Ensure assignmentHistory is an array before pushing
    if (!Array.isArray(complaint.assignmentHistory)) {
      complaint.assignmentHistory = [];
    }
    complaint.assignmentHistory.push({
      assignedTo: staff._id,
      assignedBy: req.user._id,
      notes,
    });
    complaint.status = "IN_PROGRESS";

    // Ensure statusHistory is an array before pushing
    if (!Array.isArray(complaint.statusHistory)) {
      complaint.statusHistory = [];
    }
    complaint.statusHistory.push({
      status: "IN_PROGRESS",
      updatedBy: req.user._id,
      notes: "Assigned manually by admin",
    });

    await complaint.save();

    req.io.emit("complaintUpdated");
    // Create a notification for the assigned staff member
    createNotification(
      staff._id,
      `You have been assigned a new complaint: "${complaint.title}"`,
      `/complaints/${complaint._id}`,
    );

    res.json({ message: "Complaint assigned successfully", complaint });
  } catch (error) {
    res.status(500).json({ message: "Failed to assign complaint" });
  }
};

exports.updateComplaintStatus = async (req, res) => {
  try {
    const { status, notes } = req.body;
    const complaint = await Complaint.findById(req.params.id);

    if (!complaint)
      return res.status(404).json({ message: "Complaint not found" });

    if (
      req.user.role !== "Admin" &&
      !complaint.assignedTo?.equals(req.user._id)
    ) {
      return res
        .status(403)
        .json({ message: "You can only update your assigned complaints" });
    }

    // Staff can only set status to IN_PROGRESS or COMPLETED
    if (
      req.user.role !== "Admin" &&
      !["IN_PROGRESS", "COMPLETED"].includes(status)
    ) {
      return res.status(403).json({
        message: "Staff can only set status to In Progress or Completed.",
      });
    }

    if (!Complaint.schema.path("status").enumValues.includes(status))
      return res.sendStatus(400);
    if (
      req.user.role !== "Admin" &&
      ["RESOLVED", "COMPLETED"].includes(complaint.status)
    )
      return res.sendStatus(403);
    if (!["RESOLVED", "COMPLETED"].includes(status))
      complaint.resolvedAt = undefined;
    complaint.status = status;
    complaint.statusHistory.push({
      status,
      updatedBy: req.user._id,
      notes,
    });

    if (status === "RESOLVED" || status === "COMPLETED")
      complaint.resolvedAt = new Date();

    await complaint.save();

    // Emit a real-time event
    req.io.emit("complaintUpdated");

    // Create a notification for the user who filed the complaint
    createNotification(
      complaint.reporter,
      `The status of your complaint "${complaint.title}" has been updated to ${status}`,
      `/complaints/${complaint._id}`,
    );

    res.json({ message: "Complaint status updated successfully", complaint });
  } catch (error) {
    res.status(500).json({ message: "Failed to update complaint" });
  }
};

exports.updateComplaint = async (req, res) => {
  try {
    const updates = {};
    for (const field of ["priority", "type", "title", "description"])
      if (typeof req.body[field] === "string") updates[field] = req.body[field];
    if (!Object.keys(updates).length) return res.sendStatus(400);
    const complaint = await Complaint.findByIdAndUpdate(
      req.params.id,
      { $set: updates },
      { returnDocument: "after", runValidators: true },
    );
    if (!complaint) return res.sendStatus(404);
    req.io.emit("complaintUpdated");
    res.json({ complaint });
  } catch (error) {
    res.status(500).json({ message: "Failed to update complaint" });
  }
};

exports.deleteComplaint = async (req, res) => {
  try {
    const deleted = await Complaint.findByIdAndDelete(req.params.id);
    if (!deleted)
      return res.status(404).json({ message: "Complaint not found" });

    const ids = deleted.attachments
      .filter((a) => /^\/uploads\/complaints\/[a-f0-9]{24}$/.test(a))
      .map((a) => a.split("/").pop());
    if (ids.length)
      await mongoose.model("Evidence").deleteMany({ _id: { $in: ids } });
    req.io.emit("complaintUpdated");
    res.json({ message: "Complaint deleted successfully" });
  } catch (error) {
    res.status(500).json({ message: "Failed to delete complaint" });
  }
};
// Get simplified complaints data for heatmap (public route)
exports.getHeatmapData = async (req, res) => {
  try {
    const complaints = await Complaint.find(
      { "location.coordinates.coordinates": { $exists: true, $ne: [] } },
      {
        location: 1,
        city: 1,
        status: 1,
        createdAt: 1,
        slaHours: 1,
        dueAt: 1,
      },
    );

    const formatted = complaints
      .map((c) => {
        const coords = c.location?.coordinates?.coordinates; // <-- FIXED HERE
        if (!coords || coords.length < 2) return null;

        return {
          lat: Number(coords[1].toFixed(2)), // GeoJSON = [lng, lat]
          lng: Number(coords[0].toFixed(2)),
          city: c.location?.city || c.city || "Unknown",
          status: c.status,
          createdAt: c.createdAt,
          slaHours: c.slaHours || null,
          overdue: c.dueAt ? new Date() > new Date(c.dueAt) : false,
        };
      })
      .filter(Boolean);

    res.json(formatted);
  } catch (err) {
    res.status(500).json({ message: "Failed to load heatmap data" });
  }
};
// server/controller/complaint.js

// 📤 Export Complaints to CSV (Admin Only)

const { stringify } = require("csv-stringify/sync");

exports.exportComplaintsToCSV = async (req, res) => {
  try {
    const query = buildComplaintsQuery(req.user, req.query);

    const complaints = await Complaint.find(query)
      .populate("assignedTo", "fullName profession")
      .populate("reporter", "fullName email");

    if (complaints.length === 0) {
      return res.status(404).json({ message: "No complaints found to export" });
    }

    const data = complaints.map((c) => ({
      ID: c._id.toString(),
      Title: c.title,
      Description: c.description,
      Type: c.type,
      Priority: c.priority,
      Status: c.status,
      Reporter: c.reporter?.fullName || "N/A",
      AssignedTo: c.assignedTo?.fullName || "Unassigned",
      Profession: c.assignedTo?.profession || "N/A",
      City: c.location?.city || "Unknown",
      CreatedAt: c.createdAt?.toISOString(),
      UpdatedAt: c.updatedAt?.toISOString(),
    }));

    for (const row of data)
      for (const key in row)
        if (/^\s*[=+@-]/.test(row[key])) row[key] = "'" + row[key];
    const csv = stringify(data, { header: true, escape_formulas: true });

    res.header("Content-Type", "text/csv");
    res.attachment(`complaints_export_${Date.now()}.csv`);
    return res.send(csv);
  } catch (err) {
    res.status(500).json({ message: "Failed to export complaints" });
  }
};

exports.checkDuplicates = async (req, res, next) => {
  try {
    if (!validReport(req.body))
      return res
        .status(400)
        .json({ message: "Enter a city, location and report details." });
    res.json({ duplicates: await getNearbyDuplicates(req.body) });
  } catch (err) {
    next(err);
  }
};
exports.supportComplaint = async (req, res) => {
  try {
    const complaintId = req.params.id;
    const userId = req.user._id;

    const complaint = await Complaint.findOneAndUpdate(
      { _id: complaintId, supporters: { $ne: userId } },
      { $addToSet: { supporters: userId } },
      { returnDocument: "after" },
    );
    if (!complaint)
      return res
        .status(409)
        .json({ message: "Report unavailable or already supported." });
    // Create a notification for the reporter of the complaint
    if (
      complaint.reporter &&
      complaint.reporter.toString() !== userId.toString()
    ) {
      createNotification(
        complaint.reporter,
        `Someone supported your complaint: "${complaint.title}". It now has ${complaint.supporters.length} supporters!`,
        `/complaints/${complaint._id}`,
      );
    }

    res.status(200).json({
      message: "Complaint supported successfully.",
      supporters: complaint.supporters.length,
    });
  } catch (error) {
    res.status(500).json({ message: "Failed to support complaint" });
  }
};

exports.analyzeComplaintImageController = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: "No image file provided." });
    }

    if (!process.env.GEMINI_API_KEY)
      return res.status(503).json({
        message:
          "Image suggestions are unavailable. Enter the details manually.",
      });
    const analysis = await geminiService.analyzeComplaintImage(
      req.file.buffer,
      req.file.mimetype,
    );
    res.json({ analysis });
  } catch (error) {
    res.status(500).json({ message: "Failed to analyze image" });
  }
};
exports.verify = async (req, res, next) => {
  try {
    const { action, notes } = req.body;
    if (!["CONFIRM", "REJECT"].includes(action)) return res.sendStatus(400);
    const status = action === "CONFIRM" ? "RESOLVED" : "IN_PROGRESS";
    const update = {
      $set: { status },
      $push: {
        statusHistory: {
          status,
          updatedBy: req.user.id,
          notes: typeof notes === "string" ? notes.slice(0, 500) : action,
        },
      },
    };
    if (action === "REJECT") update.$unset = { resolvedAt: 1 };
    const result = await Complaint.findOneAndUpdate(
      { _id: req.params.id, reporter: req.user.id, status: "COMPLETED" },
      update,
      { returnDocument: "after" },
    );
    if (!result) return res.sendStatus(409);
    req.io.emit("complaintUpdated");
    res.json({ status });
  } catch (err) {
    next(err);
  }
};
