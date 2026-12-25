const User = require("../models/user.model");
const { exact, key } = require("./cities");

// Illustrative service windows, in elapsed hours. Confirm with each local body.
const engineering = [
  "Junior Engineer",
  "Assistant Engineer",
  "Executive Engineer",
];
const services = {
  Roads: {
    types: ["Potholes", "Road Damage", "Road Blockage"],
    hours: 72,
    posts: engineering,
  },
  Water: {
    types: [
      "Water Leakage",
      "Broken Pipe",
      "Water Supply Issue",
      "Clogged Drain",
      "Sewage Issue",
    ],
    hours: 24,
    posts: engineering,
  },
  Lighting: {
    types: ["Street Light Failure", "Lighting"],
    hours: 48,
    posts: engineering,
  },
  Sanitation: {
    types: [
      "Garbage",
      "Street Cleaning",
      "Waste Management",
      "Public Restroom Issue",
      "Recycling Issue",
      "Pest Control",
      "Health Hazard",
      "Animal Control",
    ],
    hours: 24,
    posts: [
      "Sanitary Inspector",
      "Sanitation Superintendent",
      "Health Officer",
    ],
  },
  Parks: {
    types: ["Tree Damage", "Park Maintenance"],
    hours: 72,
    posts: [
      "Horticulture Supervisor",
      "Horticulture Officer",
      "Department Head",
    ],
  },
  Grievances: {
    types: [],
    hours: 48,
    posts: ["Complaint Officer", "Ward Officer", "Grievance Nodal Officer"],
  },
};
const executive = "Executive";
const finalLevel = 3;
const overrides = process.env.MUNICIPAL_POLICIES
  ? JSON.parse(process.env.MUNICIPAL_POLICIES)
  : {};
function policy(city, department) {
  const local = Object.hasOwn(overrides, key(city)) ? overrides[key(city)] : {};
  const service = services[department];
  const config = local.services?.[department] || {};
  const posts = config.posts || service.posts;
  const hours = config.hours ?? service.hours;
  const reviewHours = local.reviewHours ?? 24;
  if (
    ![reviewHours, hours].every((n) => Number.isFinite(n) && n > 0) ||
    !Array.isArray(posts) ||
    posts.length !== 3 ||
    !posts.every((p) => typeof p === "string" && p.trim())
  )
    throw Error("Invalid municipal policy");
  return {
    hours,
    reviewHours,
    posts: [...posts, local.head || "Municipal Commissioner"],
  };
}
for (const city of Object.keys(overrides))
  for (const department of Object.keys(services)) policy(city, department);
function departmentFor(type) {
  return (
    Object.keys(services).find((d) => services[d].types.includes(type)) ||
    "Grievances"
  );
}
function roster(city) {
  const teams = Object.keys(services).flatMap((department) =>
    policy(city, department)
      .posts.slice(0, finalLevel)
      .map((profession, level) => ({ department, profession, level })),
  );
  return [
    ...teams,
    {
      department: executive,
      level: finalLevel,
      profession: policy(city, "Grievances").posts[finalLevel],
    },
  ];
}
function eligible(location, department, level) {
  const ward = level === finalLevel ? null : location.ward;
  return {
    role: "Staff",
    approvalStatus: "APPROVED",
    isEmailVerified: true,
    mfaEnabled: true,
    city: exact(location.city),
    department: level === finalLevel ? executive : department,
    level,
    ward: ward ? { $in: [ward, null, ""] } : { $in: [null, ""] },
  };
}
async function officer(location, department, level) {
  return User.findOne(eligible(location, department, level)).sort({
    ward: -1,
    _id: 1,
  });
}
function assignment(person, reason, assignedBy) {
  return {
    assignedTo: person._id,
    assignedBy,
    level: person.level,
    officer: person.fullName,
    designation: person.profession,
    notes: reason,
  };
}
// Apply the current duty post on every request, including access to evidence.
function accessScope(user) {
  if (user.role === "Admin")
    return user.city ? { "location.city": exact(user.city) } : {};
  if (user.role === "User") return { reporter: user._id };
  if (
    user.role !== "Staff" ||
    !user.city ||
    !user.department ||
    !Number.isInteger(user.level)
  )
    return { _id: { $in: [] } };
  const scope = {
    assignedTo: user._id,
    "location.city": exact(user.city),
    escalationLevel: user.level,
  };
  if (user.level !== finalLevel || user.department !== executive)
    scope.department = user.department;
  if (user.ward) scope["location.ward"] = user.ward;
  return scope;
}
module.exports = {
  accessScope,
  departmentFor,
  policy,
  roster,
  officer,
  eligible,
  assignment,
  finalLevel,
};
