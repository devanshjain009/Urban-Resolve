const multer = require("multer");
const mongoose = require("mongoose");
const File = mongoose.model(
  "Evidence",
  new mongoose.Schema({ bytes: Buffer, ext: String }),
);
const types = {
  jpg: "ffd8ff",
  png: "89504e470d0a1a0a",

  webp: "52494646",
};
exports.upload = (field) => {
  const parse = multer({
    limits: {
      files: 1,
      fileSize: 3 * 1024 * 1024,
      fields: 24,
      fieldSize: 8192,
    },
  }).single(field);
  return (req, res, next) =>
    parse(req, res, (err) => {
      if (err) return next(err);
      if (!req.file) return next();
      const buf = req.file.buffer;
      const ext = Object.keys(types).find((k) =>
        buf.subarray(0, 8).toString("hex").startsWith(types[k]),
      );
      if (!ext || (ext === "webp" && buf.toString("ascii", 8, 12) !== "WEBP"))
        return res
          .status(400)
          .json({ message: "Unsupported attachment format." });
      req.file.ext = ext;
      req.file.mimetype = ext === "jpg" ? "image/jpeg" : "image/" + ext;
      next();
    });
};
exports.saveWithFile = async (doc, file, kind) => {
  if (!file) return doc.save();
  const evidence = await File.create({ bytes: file.buffer, ext: file.ext });
  const url = "/uploads/" + kind + "/" + evidence.id;
  doc.attachments = [url];
  try {
    return await doc.save();
  } catch (err) {
    await evidence.deleteOne();
    throw err;
  }
};
exports.download = async (req, res, next) => {
  try {
    const { kind, id } = req.params;
    if (!["complaints"].includes(kind) || !mongoose.isObjectIdOrHexString(id))
      return res.sendStatus(404);
    const access = require("../services/routing").accessScope(req.user);
    if (
      kind !== "complaints" ||
      !(await mongoose
        .model("Complaint")
        .exists({ ...access, attachments: req.path }))
    )
      return res.sendStatus(403);
    const file = await File.findById(id);
    if (!file) return res.sendStatus(404);
    await require("../services/audit").record("evidence.downloaded", req.user, {
      target: id,
    });
    res
      .set("Cache-Control", "private, no-store")
      .attachment("document." + file.ext)
      .type("application/octet-stream")
      .send(file.bytes);
  } catch (err) {
    next(err);
  }
};
