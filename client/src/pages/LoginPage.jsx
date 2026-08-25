import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useUser } from "../context/UserContext";

const LoginPage = () => {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const { login, user } = useUser();
  const navigate = useNavigate();

  const handleLogin = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const result = await login(email, password);
      if (result.success) {
        // Redirect based on user role after successful login
        const userRole = JSON.parse(localStorage.getItem("user"))?.role;
        if (userRole === "Admin" || userRole === "Staff" || userRole === "Builder") {
          navigate("/dashboard");
        } else {
          navigate("/");
        }
      } else {
        setError(result.message || "Invalid email or password.");
      }
    } catch (err) {
      setError("An unexpected error occurred. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 text-gray-200">
        <div className="max-w-md w-full">
          <div className="glass-card rounded-3xl p-8 md:p-12 shadow-2xl">
            <div className="text-center mb-8">
              <h1 className="text-4xl font-extrabold text-white">
                Welcome Back
              </h1>
              <p className="text-gray-400 mt-2">
                Log in to Urban-Resolve.
              </p>
            </div>
            <form onSubmit={handleLogin} className="space-y-6">
              <div>
                <label
                  htmlFor="email"
                  className="block text-sm font-semibold mb-2"
                >
                  Email Address
                </label>
                <input
                  type="email"
                  id="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="ringmaster@circus.com"
                  required
                  className="form-input w-full p-3 rounded-lg text-base"
                />
              </div>
              <div>
                <label
                  htmlFor="password"
                  className="block text-sm font-semibold mb-2"
                >
                  Password
                </label>
                <input
                  type="password"
                  id="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                  className="form-input w-full p-3 rounded-lg text-base"
                />
                <div className="text-right mt-2">
                  <Link to="/forgot-password" className="text-sm text-gold hover:underline">
                    Forgot Password?
                  </Link>
                </div>
              </div>
              {error && (
                <p className="text-red-400 text-sm text-center">{error}</p>
              )}
              <div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full btn-primary-gradient font-bold py-3 px-6 text-lg rounded-xl mt-4 transition-all disabled:bg-gray-500"
                >
                  {loading ? "Logging In..." : "Login"}
                </button>
              </div>

            </form>
            <p className="text-center text-sm text-gray-400 mt-8">
              Don't have an account?{" "}
              <Link
                to="/register"
                className="font-semibold text-gold hover:underline"
              >
                Register here
              </Link>
            </p>
          </div>
        </div>
      </div>
  );
};

export default LoginPage;
