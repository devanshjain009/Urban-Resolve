import React, { useState } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { useUser } from "../context/shared";
import PasswordStrengthIndicator from "../components/PasswordStrengthIndicator";

const categoryOptions = [
  "Electrician",
  "Plumber",
  "Cleaner",
  "Road Worker",
  "Gardener",
  "Mechanics",
  "Other",
];

const RegisterPage = () => {
  const [registerType, setRegisterType] = useState("user"); // 'user' or 'builder'
  const [formData, setFormData] = useState({
    fullName: "",
    companyName: "",
    email: "",
    password: "",
    confirmPassword: "",
    role: "User",
    city: "",
    contactPhone: "",
    experienceYears: 1,
    categories: [],
  });
  const [certFile, setCertFile] = useState(null);
  const [pendingSuccessMsg, setPendingSuccessMsg] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const { register } = useUser();
  const navigate = useNavigate();
  const { state } = useLocation();
  const next = state?.from === "/report" ? "/report" : "/dashboard/citizen";

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    if (type === "checkbox" && name === "category") {
      setFormData((prev) => {
        const cats = checked
          ? [...prev.categories, value]
          : prev.categories.filter((c) => c !== value);
        return { ...prev, categories: cats };
      });
      return;
    }
    setFormData({ ...formData, [name]: value });
  };

  const handleFileChange = (e) => {
    if (e.target.files[0]) {
      setCertFile(e.target.files[0]);
    }
  };

  const handleRegister = async (e) => {
    e.preventDefault();
    setError("");
    setPendingSuccessMsg("");

    if (formData.password !== formData.confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    if (registerType === "builder" && !certFile) {
      setError(
        "Please upload your Builder/Contractor license or certificate document.",
      );
      return;
    }

    setLoading(true);
    try {
      const payload = {
        ...formData,
        role: registerType === "builder" ? "Builder" : formData.role,
      };

      delete payload.confirmPassword;
      const result = await register(
        payload,
        registerType === "builder" ? certFile : null,
      );
      if (result.success) {
        if (result.approvalStatus === "PENDING" || registerType === "builder") {
          setPendingSuccessMsg(
            "Registration submitted successfully! Your Builder application has been sent to the Admin for certificate & background verification. You will be able to log in once approved.",
          );
        } else {
          navigate(next, { replace: true });
        }
      } else {
        setError(result.message || "Registration failed.");
      }
    } catch (err) {
      setError(err.response?.data?.message || "An unexpected error occurred.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className=" flex items-center justify-center p-4 text-gray-200">
      <div className="max-w-lg w-full">
        <div className="glass-card rounded-3xl p-6 md:p-10 shadow-2xl">
          {/* Header */}
          <div className="text-center mb-6">
            <h1 className="text-3xl font-extrabold text-white">
              Create your account
            </h1>
            <p className="text-gray-400 text-sm mt-1">
              Create an account to report issues or register as a Builder firm.
            </p>
          </div>

          {/* Tab Selector */}
          <div className="flex rounded-xl bg-slate-900/80 p-1 mb-6 border border-slate-800">
            <button
              type="button"
              onClick={() => {
                setRegisterType("user");
                setError("");
                setPendingSuccessMsg("");
              }}
              className={`flex-1 py-2.5 text-xs font-bold rounded-lg transition-all ${
                registerType === "user"
                  ? "bg-teal-500 text-slate-950 shadow-md"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              Citizen / User
            </button>
            <button
              type="button"
              onClick={() => {
                setRegisterType("builder");
                setError("");
                setPendingSuccessMsg("");
              }}
              className={`flex-1 py-2.5 text-xs font-bold rounded-lg transition-all ${
                registerType === "builder"
                  ? "bg-teal-500 text-slate-950 shadow-md"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              Builder / Contractor Firm
            </button>
          </div>

          {pendingSuccessMsg ? (
            <div className="rounded-2xl border border-teal-500/40 bg-teal-950/40 p-6 text-center space-y-4">
              <p className="text-sm font-medium text-teal-200">
                {pendingSuccessMsg}
              </p>
              <Link
                to="/login"
                state={state}
                className="inline-block btn-primary-gradient font-bold py-2.5 px-6 rounded-xl text-sm"
              >
                Go to Login
              </Link>
            </div>
          ) : (
            <form onSubmit={handleRegister} className="space-y-4">
              {registerType === "builder" ? (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-slate-400 uppercase mb-1">
                      Company / Firm Name *
                    </label>
                    <input
                      aria-label="Company name"
                      type="text"
                      name="companyName"
                      value={formData.companyName}
                      onChange={handleChange}
                      required
                      placeholder="e.g. Apex Infrastructure Services"
                      className="form-input w-full p-2.5 rounded-lg text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-400 uppercase mb-1">
                      Owner / Contact Name *
                    </label>
                    <input
                      aria-label="Full name"
                      type="text"
                      name="fullName"
                      value={formData.fullName}
                      onChange={handleChange}
                      required
                      placeholder="Full Name"
                      className="form-input w-full p-2.5 rounded-lg text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-400 uppercase mb-1">
                      Contact Phone *
                    </label>
                    <input
                      aria-label="Contact phone"
                      type="tel"
                      name="contactPhone"
                      value={formData.contactPhone}
                      onChange={handleChange}
                      required
                      placeholder="+91 9876543210"
                      className="form-input w-full p-2.5 rounded-lg text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-400 uppercase mb-1">
                      Years of Experience *
                    </label>
                    <input
                      aria-label="Experience years"
                      type="number"
                      name="experienceYears"
                      min="0"
                      max="50"
                      value={formData.experienceYears}
                      onChange={handleChange}
                      required
                      className="form-input w-full p-2.5 rounded-lg text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-400 uppercase mb-1">
                      Work Categories / Specialization
                    </label>
                    <div className="grid grid-cols-2 gap-2 mt-1 bg-slate-900/60 p-3 rounded-lg border border-slate-800">
                      {categoryOptions.map((cat) => (
                        <label
                          key={cat}
                          className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer"
                        >
                          <input
                            aria-label="Category"
                            type="checkbox"
                            name="category"
                            value={cat}
                            checked={formData.categories.includes(cat)}
                            onChange={handleChange}
                            className="rounded border-slate-700 text-teal-500 focus:ring-teal-500"
                          />
                          {cat}
                        </label>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-400 uppercase mb-1">
                      Certificate / License Document (PDF, JPG, PNG or WebP up
                      to 3 MB) *
                    </label>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,.pdf"
                      onChange={handleFileChange}
                      required
                      className="w-full text-xs text-slate-300 p-2 rounded-lg bg-slate-900/80 border border-slate-800"
                    />
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-slate-400 uppercase mb-1">
                      Full Name *
                    </label>
                    <input
                      aria-label="Full name"
                      type="text"
                      name="fullName"
                      value={formData.fullName}
                      onChange={handleChange}
                      required
                      placeholder="Your full name"
                      className="form-input w-full p-2.5 rounded-lg text-sm"
                    />
                  </div>
                </>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-400 uppercase mb-1">
                  City *
                </label>
                <input
                  aria-label="City"
                  type="text"
                  name="city"
                  value={formData.city}
                  placeholder="Enter your city"
                  onChange={handleChange}
                  required
                  className="form-input w-full p-2.5 rounded-lg text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-400 uppercase mb-1">
                  Email Address *
                </label>
                <input
                  aria-label="Email"
                  type="email"
                  name="email"
                  value={formData.email}
                  onChange={handleChange}
                  required
                  placeholder="you@example.com"
                  className="form-input w-full p-2.5 rounded-lg text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-400 uppercase mb-1">
                  Password *
                </label>
                <input
                  aria-label="Password"
                  type="password"
                  name="password"
                  value={formData.password}
                  onChange={handleChange}
                  required
                  className="form-input w-full p-2.5 rounded-lg text-sm"
                />
                <PasswordStrengthIndicator password={formData.password} />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-400 uppercase mb-1">
                  Confirm Password *
                </label>
                <input
                  aria-label="Confirm password"
                  type="password"
                  name="confirmPassword"
                  value={formData.confirmPassword}
                  onChange={handleChange}
                  required
                  className="form-input w-full p-2.5 rounded-lg text-sm"
                />
              </div>

              {error && (
                <p role="alert" className="text-red-400 text-xs text-center">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full btn-primary-gradient font-bold py-3 px-6 text-sm rounded-xl mt-2 transition-all disabled:bg-gray-500"
              >
                {loading
                  ? "Submitting..."
                  : registerType === "builder"
                    ? "Submit Builder Registration"
                    : "Create Account"}
              </button>
            </form>
          )}

          <p className="text-center text-xs text-gray-400 mt-6">
            Already have an account?{" "}
            <Link
              to="/login"
              state={state}
              className="font-semibold text-gold hover:underline"
            >
              Login here
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
};

export default RegisterPage;
