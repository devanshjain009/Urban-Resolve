const cron = require("node-cron");
const { Complaint } = require("../models/Complaint");
const { createNotification } = require("../controller/notification.controller");
async function checkSlaViolations() {
  const due = {
    status: { $in: ["OPEN", "IN_PROGRESS"] },
    dueAt: { $lt: new Date() },
  };
  const reports = await Complaint.find(due).select("_id").limit(200);
  for (const { _id } of reports) {
    const report = await Complaint.findOneAndUpdate(
      { _id, ...due },
      {
        $set: { status: "ESCALATED" },
        $push: {
          statusHistory: { status: "ESCALATED", updatedAt: new Date() },
        },
      },
      { returnDocument: "after" },
    );
    if (!report) continue;
    for (const recipient of [report.reporter, report.assignedTo].filter(
      Boolean,
    ))
      await createNotification(
        recipient,
        "An overdue report was escalated: " + report.title,
        "/dashboard",
      );
  }
}
exports.scheduleSlaMonitoring = () =>
  cron.schedule("*/15 * * * *", checkSlaViolations, { noOverlap: true });
exports.checkSlaViolations = checkSlaViolations;
