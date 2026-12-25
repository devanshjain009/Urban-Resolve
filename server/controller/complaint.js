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

const {
  departmentFor,
  policy,
  officer,
  eligible,
  assignment,
} = require("../services/routing");
const { locate, exact } = require("../services/cities");
const { publicScope } = require("./feed");
const { accessScope } = require("../services/routing");
const { record } = require("../services/audit");
function scopedId(req) {
  // Resident detail checks return 403 below to preserve the existing API.
  return {
    _id: req.params.id,
    ...(req.user.role === "User" ? {} : accessScope(req.user)),
  };
}
function auditReport(req, report, action) {
  return record(action, req.user, {
    city: report.location.city,
    target: report.id,
  });
}
function notifyChange(req, report) {
  req.io
    .to(
      [req.user._id, report.reporter, report.assignedTo]
        .filter(Boolean)
        .map(String),
    )
    .emit("complaintUpdated");
}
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
  const query = {
    status: { $in: activeStatuses },
    visibility: "PUBLIC",
    "location.cityKey": location.cityKey,
  };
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
        title: c.title,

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

    const { visibility = "PRIVATE" } = req.body;
    if (!["PRIVATE", "PUBLIC"].includes(visibility))
      return res.status(400).json({ message: "Invalid visibility." });
    location = await locate(req.user, location);
    if (!location)
      return res.status(400).json({
        message:
          "Select a pin inside your registered municipality. Check boundary coverage if this persists.",
      });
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
    const department = departmentFor(type);
    const config = policy(location.city, department);
    const assignedStaff = await officer(location, department, 0);
    const complaint = new Complaint({
      visibility,
      department,
      slaHours: config.hours,
      assignmentHistory: assignedStaff
        ? [assignment(assignedStaff, "Initial routing")]
        : [],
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
            ? "Assigned to " +
              assignedStaff.fullName +
              " · " +
              assignedStaff.profession
            : "Complaint created",
        },
      ],
    });

    await saveWithFile(complaint, req.file, "complaints");
    await auditReport(req, complaint, "complaint.created");
    notifyChange(req, complaint);
    if (assignedStaff)
      await createNotification(
        assignedStaff._id,
        "New assignment · " + title,
        "/dashboard",
      );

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
  const query = accessScope(user);
  const { status, priority, type, city, search } = queryParams;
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
  if (user.role === "Admin" && !user.city && city?.trim())
    query["location.city"] = exact(city);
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

    if (req.user.role !== "User")
      await record("reports.listed", req.user, { target: "page " + page });
    res.status(200).json({
      complaints: complaints.map((doc) => {
        const row = doc.toObject();
        const department = row.department || departmentFor(row.type);
        const posts = policy(row.location.city, department).posts;
        if (req.user.role === "User") {
          row.votes = row.supporters?.length || 0;
          delete row.supporters;
        }
        return { ...row, department, nextPost: posts[row.escalationLevel + 1] };
      }),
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
    const complaint = await Complaint.findOne(scopedId(req))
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
      req.user.role === "Staff" &&
      !complaint.assignedTo?._id?.equals(req.user._id)
    ) {
      return res
        .status(403)
        .json({ message: "You can only access your assigned complaints" });
    }

    const row = complaint.toObject();
    if (req.user.role === "User") delete row.supporters;
    await auditReport(req, complaint, "complaint.viewed");
    res.json(row);
  } catch (error) {
    res.status(500).json({ message: "Failed to fetch complaint" });
  }
};

exports.assignComplaint = async (req, res) => {
  try {
    const { staffId } = req.body;
    const complaint = await Complaint.findOne(scopedId(req));

    if (!complaint)
      return res.status(404).json({ message: "Complaint not found" });

    if (!mongoose.isObjectIdOrHexString(staffId)) return res.sendStatus(400);
    if (["RESOLVED", "COMPLETED"].includes(complaint.status))
      return res.sendStatus(409);
    const department = complaint.department || departmentFor(complaint.type);
    const staff = await User.findOne({
      _id: staffId,
      ...eligible(complaint.location, department, complaint.escalationLevel),
    });
    if (!staff)
      return res.status(400).json({
        message: "Choose an officer for this department, ward and level.",
      });
    complaint.department = department;
    complaint.assignedTo = staff._id;
    complaint.assignmentHistory.push(
      assignment(staff, "Manual assignment", req.user._id),
    );
    complaint.status = complaint.escalationBlocked
      ? "ESCALATED"
      : "IN_PROGRESS";
    complaint.statusHistory.push({
      status: complaint.status,
      updatedBy: req.user._id,
      notes: "Assigned to " + staff.fullName + " · " + staff.profession,
    });
    await complaint.save();

    notifyChange(req, complaint);
    await auditReport(req, complaint, "complaint.assigned");
    // Create a notification for the assigned staff member
    createNotification(
      staff._id,
      `You have been assigned a new complaint: "${complaint.title}"`,
      "/dashboard",
    );

    res.json({ message: "Complaint assigned successfully", complaint });
  } catch (error) {
    if (error.name === "VersionError") return res.sendStatus(409);
    res.status(500).json({ message: "Failed to assign complaint" });
  }
};

exports.updateComplaintStatus = async (req, res) => {
  try {
    const { status, notes } = req.body;
    const complaint = await Complaint.findOne(scopedId(req));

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

    if (
      status === "ESCALATED" ||
      !Complaint.schema.path("status").enumValues.includes(status)
    )
      return res.sendStatus(400);
    if (
      req.user.role !== "Admin" &&
      ["RESOLVED", "COMPLETED"].includes(complaint.status)
    )
      return res.sendStatus(403);
    if (!["RESOLVED", "COMPLETED"].includes(status))
      complaint.resolvedAt = undefined;
    if (
      complaint.escalationBlocked &&
      ["RESOLVED", "COMPLETED"].includes(status)
    )
      complaint.escalationBlocked = false;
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
    notifyChange(req, complaint);

    await auditReport(req, complaint, "status." + status.toLowerCase());
    // Create a notification for the user who filed the complaint
    createNotification(
      complaint.reporter,
      `The status of your complaint "${complaint.title}" has been updated to ${status}`,
      "/dashboard",
    );

    res.json({ message: "Complaint status updated successfully", complaint });
  } catch (error) {
    if (error.name === "VersionError") return res.sendStatus(409);
    res.status(500).json({ message: "Failed to update complaint" });
  }
};

exports.updateComplaint = async (req, res) => {
  try {
    const updates = {};
    for (const field of ["priority", "title", "description"])
      if (typeof req.body[field] === "string") updates[field] = req.body[field];
    if (!Object.keys(updates).length) return res.sendStatus(400);
    const complaint = await Complaint.findOneAndUpdate(
      scopedId(req),
      { $set: updates },
      { returnDocument: "after", runValidators: true },
    );
    if (!complaint) return res.sendStatus(404);
    notifyChange(req, complaint);
    await auditReport(req, complaint, "complaint.edited");
    res.json({ complaint });
  } catch (error) {
    res.status(500).json({ message: "Failed to update complaint" });
  }
};

exports.deleteComplaint = async (req, res) => {
  try {
    const deleted = await Complaint.findOneAndDelete(scopedId(req));
    if (!deleted)
      return res.status(404).json({ message: "Complaint not found" });

    const ids = deleted.attachments
      .filter((a) => /^\/uploads\/complaints\/[a-f0-9]{24}$/.test(a))
      .map((a) => a.split("/").pop());
    if (ids.length)
      await mongoose.model("Evidence").deleteMany({ _id: { $in: ids } });
    await auditReport(req, deleted, "complaint.deleted");
    notifyChange(req, deleted);
    res.json({ message: "Complaint deleted successfully" });
  } catch (error) {
    res.status(500).json({ message: "Failed to delete complaint" });
  }
};
// Get simplified complaints data for heatmap (public route)
exports.getHeatmapData = async (req, res) => {
  try {
    const complaints = await Complaint.find(
      {
        visibility: "PUBLIC",
        "location.coordinates.coordinates": { $exists: true, $ne: [] },
      },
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

    await record("reports.exported", req.user, {
      subject: req.user.id,
      threshold: 3,
    });
    res.header("Content-Type", "text/csv");
    res.attachment(`complaints_export_${Date.now()}.csv`);
    return res.send(csv);
  } catch (err) {
    res.status(500).json({ message: "Failed to export complaints" });
  }
};

exports.previewLocation = async (req, res, next) => {
  try {
    const { coordinates } = req.body || {};
    const location = { coordinates: { coordinates }, city: req.user.city };
    if (
      !validReport({
        title: "pin",
        description: "pin",
        type: "Other",
        location,
      })
    )
      return res.sendStatus(400);
    const area = await locate(req.user, location);
    if (!area)
      return res.status(422).json({
        message:
          "The pin does not match a single supported area in your municipality. Check its position.",
      });
    const { city, district, ward, ulb } = area;
    res.json({ city, district, ward, ulb });
  } catch (err) {
    next(err);
  }
};
exports.checkDuplicates = async (req, res, next) => {
  try {
    if (!validReport(req.body))
      return res
        .status(400)
        .json({ message: "Enter a city, location and report details." });
    const location = await locate(req.user, req.body.location);
    if (!location)
      return res.status(400).json({
        message:
          "Pin outside your registered municipality or missing boundary coverage.",
      });
    res.json({
      duplicates: await getNearbyDuplicates({ ...req.body, location }),
    });
  } catch (err) {
    next(err);
  }
};
exports.supportComplaint = async (req, res) => {
  try {
    const complaintId = req.params.id;
    const userId = req.user._id;

    const complaint = await Complaint.findOneAndUpdate(
      {
        ...publicScope(req.user),
        _id: complaintId,
        supporters: { $ne: userId },
      },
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
        "/dashboard",
      );
    }

    await record("vote.added", req.user, {
      target: complaintId,
      subject: req.user.id,
      threshold: 10,
      windowMs: 60000,
    });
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
      $inc: { __v: 1 },
      $set: { status, escalationBlocked: false },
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
    await auditReport(req, result, "repair." + action.toLowerCase());
    notifyChange(req, result);
    if (action === "REJECT" && result.assignedTo)
      await createNotification(
        result.assignedTo,
        "Repair disputed · " + result.title,
        "/dashboard",
      );
    res.json({ status });
  } catch (err) {
    next(err);
  }
};
