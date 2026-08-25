const path = require("path");
const fs = require("fs");
const multer = require("multer");
const mongoose = require("mongoose");
const  {Complaint}  = require("../models/Complaint");
const User = require("../models/user.model");
const { createNotification } = require('./notification.controller');
const { SimpleTfIdf, getDistanceInMeters } = require("../utils/similarity");
const geminiService = require("../services/geminiService");
// =====================
// 🧠 Profession Mapping
// =====================
// =====================
// 🧠 Profession Mapping
// =====================
const typeToProfessionMap = {
  // ⚡ Electrical
  "Electricity": "Electrician",
  "Electric Shortage": "Electrician",
  "Power Outage": "Electrician",
  "Faulty Wiring": "Electrician",
  "Street Light Failure": "Electrician",
  "Lighting": "Electrician",

  // 💧 Plumbing
  "Water Leakage": "Plumber",
  "Broken Pipe": "Plumber",
  "Clogged Drain": "Plumber",

  // 🗑️ Cleaning
  "Garbage": "Cleaner",
  "Waste Management": "Cleaner",
  "Recycling Issue": "Cleaner",
  "Public Restroom Issue": "Cleaner",
  "Street Cleaning": "Cleaner",
  "Garbage Collection": "Cleaner",
  "Uncollected Debris": "Cleaner",

  // 🛣️ Roads
  "Road Damage": "Road Worker",
  "Potholes": "Road Worker",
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

  const professionKeywords = {
    electrician: ["electric", "power", "light", "wiring"],
    plumber: ["water", "pipe", "drain", "leak"],
    cleaner: ["garbage", "waste", "sanitation", "trash", "debris"],
    roadworker: ["road", "pothole", "footpath"],
    gardener: ["tree", "park", "garden", "plant"],
  };
// ✅ Helper function to check if staff matches complaint type
function matchesProfession(staff, complaint) {
  if (!staff.profession || !complaint.type) return false;

  // 1. Get the expected profession from the complaint type
  const expectedProfession = typeToProfessionMap[complaint.type];
  if (!expectedProfession) return false; // No mapping exists

  // 2. Perform a direct, case-insensitive comparison
  return staff.profession.toLowerCase() === expectedProfession.toLowerCase();
}



// -----------------------
// 📸 Multer setup for image upload
// -----------------------
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadDir = path.join(__dirname, "../uploads/complaints");
    if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
    cb(null, uniqueSuffix + path.extname(file.originalname));
  },
});

const fileFilter = (req, file, cb) => {
  const allowed = /jpeg|jpg|png|webp/;
  const ext = path.extname(file.originalname).toLowerCase();
  if (allowed.test(ext)) cb(null, true);
  else cb(new Error("Only image files (jpg, jpeg, png, webp) are allowed"));
};

const upload = multer({ storage, fileFilter });
exports.uploadComplaintImage = upload.single("image");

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
    query["location.city"] = new RegExp(`^${location.city?.trim()}$`, "i");
  }

  const candidates = await Complaint.find(query).lean();
  if (!candidates || candidates.length === 0) return [];

  const queryText = `${title || ""} ${description || ""}`;
  const candidateTexts = candidates.map(c => `${c.title || ""} ${c.description || ""}`);
  const tfidf = new SimpleTfIdf([...candidateTexts, queryText]);
  const queryVector = tfidf.vectorize(queryText);

  const matched = [];
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    const cCoords = c.location?.coordinates?.coordinates;
    let dist = Infinity;
    if (cCoords && cCoords.length === 2 && latitude != null && longitude != null) {
      dist = getDistanceInMeters(latitude, longitude, cCoords[1], cCoords[0]);
    }

    const candidateVector = tfidf.vectorize(candidateTexts[i]);
    const similarity = tfidf.cosineSimilarity(queryVector, candidateVector);
    const sameType = c.type && type && c.type.toLowerCase() === type.toLowerCase();

    // Flag as duplicate if:
    // 1) within 500 meters and same type
    // 2) within 150 meters regardless of type
    // 3) text similarity >= 0.30 and within 1000 meters
    if ((dist <= 500 && sameType) || (dist <= 150) || (similarity >= 0.30 && dist <= 1000)) {
      matched.push({
        id: c._id,
        title: c.title,
        description: c.description,
        type: c.type,
        status: c.status,
        distanceMeters: dist < Infinity ? Math.round(dist) : 0,
        distance: dist < Infinity ? `${Math.round(dist)} m` : "Nearby",
        similarity: parseFloat(similarity.toFixed(2)),
        supporters: c.supporters ? c.supporters.length : 0
      });
    }
  }

  matched.sort((a, b) => (a.distanceMeters - b.distanceMeters) || (b.similarity - a.similarity));
  return matched.slice(0, 5);
}

// ============================================================
// 🧍 Citizen: Create Complaint (Auto-Assign by Profession + City)
// ============================================================
exports.createComplaint = async (req, res) => {
  try {
    console.log("👤 Authenticated user:", req.user);
    let { title, description, type, priority, location, confirmDuplicate } = req.body;

    if (!title || !description) {
      return res.status(400).json({ message: "Title and description are required." });
    }

    // 🗺️ Parse location if sent as JSON string
    if (typeof location === "string") {
      try {
        location = JSON.parse(location);
      } catch (err) {
        console.warn("Invalid location JSON:", err);
        location = {};
      }
    }

    // 🔍 Check duplicates unless explicitly confirmed
    const isConfirmed = confirmDuplicate === true || confirmDuplicate === "true";
    if (!isConfirmed) {
      const duplicates = await getNearbyDuplicates({ title, description, type, location });
      if (duplicates.length > 0) {
        return res.status(409).json({
          message: "Potential duplicate complaint found nearby.",
          isDuplicateWarning: true,
          duplicates
        });
      }
    }

    // 🧩 Find matching staff automatically
    let assignedStaff = null;
    if (type && location?.city) {
      const expectedProfession = typeToProfessionMap[type];
      if (expectedProfession) {
        assignedStaff = await User.findOne({
          role: "staff",
          profession: expectedProfession,
          city: location.city,
        });
      }
    }

    // 🧾 Build new complaint document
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
          notes: assignedStaff ? "Auto-assigned to matching staff" : "Complaint created",
        },
      ],
    });

    // 📎 Attach image if uploaded
    if (req.file) {
      const imagePath = `/uploads/complaints/${req.file.filename}`;
      complaint.attachments = [imagePath];
    } else if (req.body.attachments) {
      let atts = req.body.attachments;
      if (typeof atts === 'string') {
        try {
          atts = JSON.parse(atts);
        } catch (e) {
          atts = [atts];
        }
      }
      complaint.attachments = Array.isArray(atts) ? atts : [atts];
    }

    await complaint.save();

    // Emit a real-time event
    req.io.emit('newComplaint', complaint);

    res.status(201).json({
      message: assignedStaff
        ? `Complaint auto-assigned to ${assignedStaff.fullName} (${assignedStaff.profession})`
        : "Complaint created successfully (awaiting staff assignment)",
      complaint,
    });
  } catch (error) {
    console.error("❌ Error creating complaint:", error);
    res.status(500).json({ message: "Failed to create complaint", error: error.message });
  }
};

// ============================================================
// 🔍 Check Duplicates Endpoint
// ============================================================
exports.checkDuplicates = async (req, res) => {
  try {
    let { title, description, type, location } = req.body;

    if (typeof location === "string") {
      try {
        location = JSON.parse(location);
      } catch (err) {}
    }

    const duplicates = await getNearbyDuplicates({ title, description, type, location });
    res.status(200).json({ duplicates });
  } catch (error) {
    console.error("Error checking duplicates:", error);
    res.status(500).json({ message: "Failed to check duplicates", error: error.message });
  }
};

// ============================================================
// 📋 Get All Complaints (role-based visibility)
// ============================================================
const buildComplaintsQuery = (user, queryParams) => {
  const query = {};
  const { status, priority, type, city, search } = queryParams;

  // 1. Role-based base query
  switch (user.role?.toLowerCase()) {
    case "admin":
      if (user.city) {
        query["location.city"] = new RegExp(user.city, "i");
      }
      break;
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
      query.status = new RegExp(`^${s}$`, "i");
    }
  }
  if (priority) query.priority = new RegExp(priority, "i");
  if (type) query.type = new RegExp(type, "i");
  // Admins can filter by any city, overriding their default user.city filter
  if (user.role?.toLowerCase() === 'admin' && city !== undefined) {
    if (city.trim() === "") {
      delete query["location.city"];
    } else {
      query["location.city"] = new RegExp(city.trim(), "i");
    }
  }

  if (search) {
    query.$or = [
      { title: new RegExp(search, "i") },
      { description: new RegExp(search, "i") },
    ];
  }

  return query;
};

exports.getComplaints = async (req, res) => {
  try {
    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 10;
    const skip = (page - 1) * limit;

    const query = buildComplaintsQuery(req.user, req.query);
    const totalComplaints = await Complaint.countDocuments(query);
    const complaints = await Complaint.find(query)
      .populate("assignedTo", "fullName email profession city")
      .populate("reporter", "fullName email city")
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
    console.error("Get Complaints Error:", error);
    res.status(500).json({ message: "Server error" });
  }
};


// ============================================================
// 📊 Get Complaint Stats
// ============================================================
exports.getComplaintStats = async (req, res) => {
  try {
    const query = buildComplaintsQuery(req.user, req.query);
    console.log("📊 Final Stats Query:", JSON.stringify(query, null, 2));

    const total = await Complaint.countDocuments(query);
    const open = await Complaint.countDocuments({ ...query, status: /^OPEN$/i });
    const inProgress = await Complaint.countDocuments({ ...query, status: /^IN_PROGRESS$/i });
    const completed = await Complaint.countDocuments({ ...query, status: /^RESOLVED$/i });
    const overdue = await Complaint.countDocuments({
      ...query,
      dueAt: { $lt: new Date() },
      status: { $ne: "RESOLVED" },
    });

    res.status(200).json({ total, open, inProgress, completed, overdue });
  } catch (error) {
    console.error("❌ Error fetching complaint stats:", error.message);
    res.status(500).json({ message: "Failed to load complaint stats" });
  }
};

// ============================================================
// 📋 Get Complaint by ID
// ============================================================
exports.getComplaintById = async (req, res) => {
  try {
    const complaint = await Complaint.findById(req.params.id)
      .populate("reporter", "fullName email city")
      .populate("assignedTo", "fullName email profession city");

    if (!complaint) return res.status(404).json({ message: "Complaint not found" });

    // Access control
    if (
      req.user.role === "citizen" &&
      !complaint.reporter._id.equals(req.user._id)
    ) {
      return res.status(403).json({ message: "Access denied" });
    }

    if (
      req.user.role === "staff" &&
      !complaint.assignedTo?._id?.equals(req.user._id)
    ) {
      return res.status(403).json({ message: "You can only access your assigned complaints" });
    }

    res.json(complaint);
  } catch (error) {
    console.error("❌ Error getting complaint:", error);
    res.status(500).json({ message: "Failed to fetch complaint", error: error.message });
  }
};

// ============================================================
// 🧑‍⚖️ Admin: Assign Complaint
// ============================================================
exports.assignComplaint = async (req, res) => {
  try {
    const { staffId, notes } = req.body;
    const complaint = await Complaint.findById(req.params.id);

    if (!complaint) return res.status(404).json({ message: "Complaint not found" });

    const staff = await User.findById(staffId);
    if (!staff || (staff.role !== "Staff" && staff.role !== "Builder"))
      return res.status(400).json({ message: "Invalid Builder / Contractor selected" });

    if (staff.role === "Builder" && staff.approvalStatus !== "APPROVED") {
      return res.status(400).json({ message: "Selected Builder has not been approved by Admin yet." });
    }

    // Ensure same city
    if (complaint.location?.city && staff.city?.toLowerCase() !== complaint.location.city?.toLowerCase()) {
      return res.status(400).json({
        message: `Staff must be in the same city (${complaint.location.city}) as the complaint.`,
      });
    }

    // Admin has the authority to assign any complaint to any staff member, so we bypass strict profession matching.
    console.log(`Admin assigning complaint. Bypassing strict profession match. Staff: '${staff.profession}', Complaint: '${complaint.type}'`);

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

    // Create a notification for the assigned staff member
    createNotification(
      staff._id,
      `You have been assigned a new complaint: "${complaint.title}"`,
      `/complaints/${complaint._id}`
    );

    res.json({ message: "Complaint assigned successfully", complaint });
  } catch (error) {
    console.error("❌ Error assigning complaint:", error);
    res.status(500).json({ message: "Failed to assign complaint", error: error.message });
  }
};

// ============================================================
// 🧑‍💼 Staff: Update Complaint Status
// ============================================================
exports.updateComplaintStatus = async (req, res) => {
  try {
    const { status, notes } = req.body;
    const complaint = await Complaint.findById(req.params.id);

    if (!complaint) return res.status(404).json({ message: "Complaint not found" });

    if (req.user.role.toLowerCase() === "staff" && !complaint.assignedTo.equals(req.user._id)) {
      return res.status(403).json({ message: "You can only update your assigned complaints" });
    }

    // Staff can only set status to IN_PROGRESS or COMPLETED
    if (req.user.role.toLowerCase() === "staff" && !['IN_PROGRESS', 'COMPLETED'].includes(status)) {
        return res.status(403).json({ message: 'Staff can only set status to In Progress or Completed.' });
    }

    complaint.status = status;
    complaint.statusHistory.push({
      status,
      updatedBy: req.user._id,
      notes,
    });

    if (status === "RESOLVED" || status === "COMPLETED") complaint.resolvedAt = new Date();

    await complaint.save();

    // Emit a real-time event
    req.io.emit('complaintUpdated', complaint);

    // Create a notification for the user who filed the complaint
    createNotification(
      complaint.reporter,
      `The status of your complaint "${complaint.title}" has been updated to ${status}`,
      `/complaints/${complaint._id}`
    );

    res.json({ message: "Complaint status updated successfully", complaint });
  } catch (error) {
    console.error("❌ Error updating status:", error);
    res.status(500).json({ message: "Failed to update complaint", error: error.message });
  }
};

// ============================================================
// 🧑‍⚖️ Admin: Update Complaint
// ============================================================
exports.updateComplaint = async (req, res) => {
  try {
    const newComplaint = await Complaint.create(req.body);
    // Emit a real-time event
    req.io.emit('newComplaint', newComplaint);

    res.status(201).json({ 
      message: "Complaint filed successfully!",
      complaint: newComplaint
    });
  } catch (error) {
    console.error("❌ Error updating complaint:", error);
    res.status(500).json({ message: "Failed to update complaint", error: error.message });
  }
};

// ============================================================
// 🧑‍⚖️ Admin: Delete Complaint
// ============================================================
exports.deleteComplaint = async (req, res) => {
  try {
    const deleted = await Complaint.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ message: "Complaint not found" });

    res.json({ message: "Complaint deleted successfully" });
  } catch (error) {
    console.error("❌ Error deleting complaint:", error);
    res.status(500).json({ message: "Failed to delete complaint", error: error.message });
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
      }
    );

    const formatted = complaints
      .map((c) => {
        const coords = c.location?.coordinates?.coordinates; // <-- FIXED HERE
        if (!coords || coords.length < 2) return null;

        return {
          lat: coords[1], // GeoJSON = [lng, lat]
          lng: coords[0],
          city: c.location?.city || c.city || "Unknown",
          status: c.status,
          createdAt: c.createdAt,
          slaHours: c.slaHours || null,
          overdue: c.dueAt ? new Date() > new Date(c.dueAt) : false,
        };
      })
      .filter(Boolean);

    if (formatted.length === 0) {
      console.log("⚠️ No complaint data found for heatmap");
    }

    res.json(formatted);
  } catch (err) {
    console.error("❌ Error loading heatmap data:", err);
    res.status(500).json({ message: "Failed to load heatmap data" });
  }
};
// server/controller/complaint.js
// ✅ Add this new function at the bottom or near others


// ============================================================
// 📤 Export Complaints to CSV (Admin Only)
// ============================================================
const { Parser } = require("json2csv");

exports.exportComplaintsToCSV = async (req, res) => {
  try {
    const query = {};
    if (req.query.city) {
      query["location.city"] = new RegExp(req.query.city, "i");
    }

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

    const json2csv = new Parser();
    const csv = json2csv.parse(data);

    res.header("Content-Type", "text/csv");
    res.attachment(`complaints_export_${Date.now()}.csv`);
    return res.send(csv);
  } catch (err) {
    console.error("❌ Error exporting complaints:", err);
    res.status(500).json({ message: "Failed to export complaints", error: err.message });
  }
};

// ============================================================
// 🔍 Check Duplicates (Geo-Temporal + Semantic Similarity)
// ============================================================
exports.checkDuplicates = async (req, res) => {
  try {
    const { title, description, type, location } = req.body;

    if (!title || !description || !type || !location) {
      return res.status(400).json({ message: "Missing required fields for duplicate check." });
    }

    let coordinates = location.coordinates?.coordinates;
    if (!coordinates || coordinates.length < 2) {
      return res.status(400).json({ message: "Invalid location coordinates." });
    }

    const [longitude, latitude] = coordinates;

    // 1. Find active complaints:
    // - Within 300m radius of given coordinates
    // - Matches specified type
    // - Created in last 30 days
    // - Active status (OPEN, IN_PROGRESS, ESCALATED)
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const activeStatuses = ["OPEN", "IN_PROGRESS", "ESCALATED"];

    const candidates = await Complaint.find({
      type,
      status: { $in: activeStatuses },
      createdAt: { $gte: thirtyDaysAgo },
      "location.coordinates": {
        $nearSphere: {
          $geometry: {
            type: "Point",
            coordinates: [longitude, latitude]
          },
          $maxDistance: 300 // 300 meters
        }
      }
    });

    if (candidates.length === 0) {
      return res.status(200).json({ duplicates: [] });
    }

    // 2. Compute text similarity on combined Title + Description
    const queryText = `${title} ${description}`;
    const candidateTexts = candidates.map(c => `${c.title} ${c.description}`);

    const tfidf = new SimpleTfIdf([...candidateTexts, queryText]);
    const queryVector = tfidf.vectorize(queryText);

    const duplicates = candidates.map((c, index) => {
      const candidateVector = tfidf.vectorize(candidateTexts[index]);
      const similarity = tfidf.cosineSimilarity(queryVector, candidateVector);

      // Compute exact distance in meters
      const cCoords = c.location?.coordinates?.coordinates;
      let distanceMeters = 0;
      if (cCoords && cCoords.length === 2) {
        distanceMeters = getDistanceInMeters(latitude, longitude, cCoords[1], cCoords[0]);
      }

      return {
        id: c._id,
        title: c.title,
        status: c.status,
        distance: `${Math.round(distanceMeters)} m`,
        similarity: parseFloat(similarity.toFixed(2)),
        supporters: c.supporters ? c.supporters.length : 0
      };
    })
    .filter(item => item.similarity > 0.75) // Only keep items with similarity > 0.75
    .sort((a, b) => b.similarity - a.similarity) // Sort by descending similarity
    .slice(0, 3); // Take top 3 matches

    res.status(200).json({ duplicates });
  } catch (error) {
    console.error("❌ Error checking duplicate complaints:", error);
    res.status(500).json({ message: "Failed to check duplicates", error: error.message });
  }
};

// ============================================================
// ➕ Support an existing Complaint
// ============================================================
exports.supportComplaint = async (req, res) => {
  try {
    const complaintId = req.params.id;
    const userId = req.user._id;

    const complaint = await Complaint.findById(complaintId);
    if (!complaint) {
      return res.status(404).json({ message: "Complaint not found." });
    }

    if (!complaint.supporters) {
      complaint.supporters = [];
    }

    // Don't support duplicate times
    const alreadySupported = complaint.supporters.some(uid => uid.toString() === userId.toString());
    if (alreadySupported) {
      return res.status(400).json({ message: "You are already supporting this complaint." });
    }

    complaint.supporters.push(userId);
    await complaint.save();

    // Create a notification for the reporter of the complaint
    if (complaint.reporter && complaint.reporter.toString() !== userId.toString()) {
      createNotification(
        complaint.reporter,
        `Someone supported your complaint: "${complaint.title}". It now has ${complaint.supporters.length} supporters!`,
        `/complaints/${complaint._id}`
      );
    }

    res.status(200).json({
      message: "Complaint supported successfully.",
      complaint
    });
  } catch (error) {
    console.error("❌ Error supporting complaint:", error);
    res.status(500).json({ message: "Failed to support complaint", error: error.message });
  }
};

// ============================================================
// 🧠 Gemini: Analyze uploaded image and extract fields
// ============================================================
exports.analyzeComplaintImageController = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: "No image file provided." });
    }

    const filePath = req.file.path;
    const mimeType = req.file.mimetype;

    const analysis = await geminiService.analyzeComplaintImage(filePath, mimeType);

    // Return the results along with the file path
    const relativePath = `/uploads/complaints/${req.file.filename}`;
    res.status(200).json({
      message: "Image analyzed successfully by Gemini",
      analysis,
      filePath: relativePath
    });
  } catch (error) {
    console.error("❌ Controller Error in analyzeImage:", error);
    res.status(500).json({ message: "Failed to analyze image", error: error.message });
  }
};
