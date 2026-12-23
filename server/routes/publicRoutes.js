const router = require("express").Router();
const { Complaint } = require("../models/Complaint");
router.get("/summary", async (req, res, next) => {
  try {
    const [summary] = await Complaint.aggregate([
      {
        $facet: {
          counts: [{ $group: { _id: "$status", count: { $sum: 1 } } }],
          overdue: [
            {
              $match: {
                dueAt: { $lt: new Date() },
                status: { $nin: ["RESOLVED", "COMPLETED"] },
              },
            },
            { $count: "count" },
          ],
          duration: [
            {
              $match: {
                status: { $in: ["RESOLVED", "COMPLETED"] },
                resolvedAt: { $type: "date" },
                createdAt: { $type: "date" },
              },
            },
            {
              $group: {
                _id: null,
                avg: { $avg: { $subtract: ["$resolvedAt", "$createdAt"] } },
              },
            },
          ],
          recentComplaints: [
            { $sort: { createdAt: -1 } },
            { $limit: 10 },
            {
              $project: {
                _id: 0,
                type: 1,
                status: 1,
                priority: 1,
                createdAt: 1,
                "location.city": 1,
              },
            },
          ],
        },
      },
    ]);
    const statusCounts = Object.fromEntries(
      summary.counts.map((row) => [row._id, row.count]),
    );
    const totals = summary.counts.reduce((n, row) => n + row.count, 0);
    const closed = (statusCounts.RESOLVED || 0) + (statusCounts.COMPLETED || 0);
    res.json({
      totals,
      statusCounts,
      resolvedRate: totals ? Math.round((100 * closed) / totals) : null,
      overdueCount: summary.overdue[0]?.count || 0,
      averageResolutionHours: summary.duration.length
        ? Number((summary.duration[0].avg / 3600000).toFixed(1))
        : null,
      recentComplaints: summary.recentComplaints,
    });
  } catch (err) {
    next(err);
  }
});
module.exports = router;
