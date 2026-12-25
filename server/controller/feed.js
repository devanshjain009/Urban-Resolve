const { Complaint } = require("../models/Complaint");
const { membership } = require("../services/cities");
const { createNotification } = require("./notification.controller");

function publicScope(user) {
  const home = membership(user.city);
  // Keep this restriction even when a vote or comment supplies a report ID.
  if (!home) return { "location.cityKey": { $in: [] } };
  return { visibility: "PUBLIC", "location.cityKey": home.cityKey };
}
exports.publicScope = publicScope;
exports.list = async (req, res, next) => {
  try {
    const page = Math.min(10000, Math.max(1, parseInt(req.query.page) || 1));
    const limit = 10,
      filter = publicScope(req.user);
    const [total, rows] = await Promise.all([
      Complaint.countDocuments(filter),
      Complaint.find(filter)
        .select(
          "title description type status department createdAt dueAt escalationLevel supporters comments.text comments.createdAt location.ward assignedTo",
        )
        .populate("assignedTo", "fullName profession -_id")
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
    ]);
    const complaints = rows.map(
      ({ supporters = [], comments = [], ...report }) => ({
        ...report,
        votes: supporters.length,
        voted: supporters.some((id) => id.equals(req.user._id)),
        comments: comments.map(({ text, createdAt }) => ({ text, createdAt })),
      }),
    );
    res.json({ complaints, page, totalPages: Math.ceil(total / limit) });
  } catch (err) {
    next(err);
  }
};
exports.comment = async (req, res, next) => {
  try {
    const text = req.body?.text;
    if (typeof text !== "string" || !text.trim() || text.length > 500)
      return res
        .status(400)
        .json({ message: "Enter a comment of up to 500 characters." });
    const comment = { text: text.trim(), createdAt: new Date() };
    const updated = await Complaint.findOneAndUpdate(
      {
        ...publicScope(req.user),
        _id: req.params.id,
        "comments.199": { $exists: false },
      },
      { $push: { comments: { ...comment, author: req.user._id } } },
      { returnDocument: "after" },
    ).select("reporter title");
    if (!updated)
      return res
        .status(404)
        .json({ message: "Report unavailable or discussion full." });
    if (updated.reporter && !updated.reporter.equals(req.user._id))
      await createNotification(
        updated.reporter,
        "New comment on " + updated.title,
        "/dashboard/citizen?feed=city",
      );
    await require("../services/audit").record("comment.added", req.user, {
      target: req.params.id,
      subject: req.user.id,
      threshold: 10,
      windowMs: 60000,
    });
    res.status(201).json(comment);
  } catch (err) {
    next(err);
  }
};
