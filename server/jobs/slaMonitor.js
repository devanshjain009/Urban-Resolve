const cron = require("node-cron");
const { Complaint } = require("../models/Complaint");
const User = require("../models/user.model");
const { createNotification } = require("../controller/notification.controller");
const {
  departmentFor,
  policy,
  officer,
  assignment,
  finalLevel,
} = require("../services/routing");
const { exact } = require("../services/cities");

async function checkSlaViolations(now = new Date()) {
  // Keep dueAt as the original resolution deadline, even after a handoff.
  const due = {
    status: { $in: ["OPEN", "IN_PROGRESS", "ESCALATED"] },
    dueAt: { $lte: now },
    $and: [
      {
        $or: [
          { escalationLevel: { $lt: finalLevel } },
          { escalationLevel: null },
        ],
      },
      {
        $or: [{ nextEscalationAt: null }, { nextEscalationAt: { $lte: now } }],
      },
    ],
  };
  const reports = Complaint.find(due)
    .select(
      "-attachments -comments -supporters -description -statusHistory -assignmentHistory",
    )
    .lean()
    .cursor();
  for await (const report of reports) {
    const { location } = report;
    const department = report.department || departmentFor(report.type);
    const config = policy(location.city, department);
    const level = report.escalationLevel || 0;
    let senior;
    for (let i = level + 1; i <= finalLevel && !senior; i++)
      senior = await officer(location, department, i);
    if (!senior && report.escalationBlocked) continue;
    const notes = senior
      ? "Deadline missed. Escalated to " +
        senior.fullName +
        " · " +
        senior.profession
      : "Deadline missed. No senior officer available. Awaiting municipal assignment.";
    const changes = {
      department,
      status: "ESCALATED",
      escalationBlocked: !senior,
    };
    const events = {
      statusHistory: { status: "ESCALATED", updatedAt: now, notes },
    };
    if (senior) {
      changes.assignedTo = senior._id;
      changes.escalationLevel = senior.level;
      changes.nextEscalationAt =
        senior.level === finalLevel
          ? null
          : new Date(now.getTime() + config.reviewHours * 3600000);
      events.assignmentHistory = {
        ...assignment(senior, "Deadline missed"),
        assignedAt: now,
      };
    }
    // Only the worker that wins the conditional write sends notifications.
    const won = await Complaint.updateOne(
      {
        ...due,
        _id: report._id,
        __v: report.__v ?? null,
        status: report.status,
      },
      { $set: changes, $push: events, $inc: { __v: 1 } },
    );
    if (!won.modifiedCount) continue;
    await require("../services/audit").record(
      senior ? "complaint.escalated" : "escalation.blocked",
      null,
      { city: location.city, target: String(report._id), flag: !senior },
    );
    const recipients = [report.reporter, report.assignedTo, senior?._id];
    if (!senior) {
      const admins = await User.find({
        role: "Admin",
        approvalStatus: "APPROVED",
        $or: [{ city: exact(location.city) }, { city: null }, { city: "" }],
      }).select("_id");
      recipients.push(...admins.map((a) => a._id));
    }
    for (const id of new Set(recipients.filter(Boolean).map(String)))
      await createNotification(id, report.title + " · " + notes, "/dashboard");
  }
}
exports.scheduleSlaMonitoring = () =>
  cron.schedule("*/15 * * * *", () => checkSlaViolations(), {
    noOverlap: true,
  });
exports.checkSlaViolations = checkSlaViolations;
