import React, { useState } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { ArrowRight, Eye, EyeOff } from "lucide-react";
import { useUser, dashboard } from "../context/shared";
export default function Login() {
  const { login } = useUser(),
    go = useNavigate(),
    { state } = useLocation();
  const [show, toggle] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function submit(e) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    const result = await login(data.get("email"), data.get("password"));
    if (result.success)
      go(
        state?.from === "/report" && result.user.role === "User"
          ? "/report"
          : dashboard(result.user.role),
        { replace: true },
      );
    else {
      setBusy(false);
      setError(result.message);
    }
  }
  return (
    <form className="glass-card sign" onSubmit={submit}>
      <img src="/mark.svg" width="46" alt="" />
      <h1>Welcome back</h1>
      <p>Sign in to report issues and track updates.</p>
      <label>
        Email address
        <input
          type="email"
          name="email"
          autoComplete="email"
          placeholder="you@example.com"
          required
        />
      </label>
      <label>
        Password
        <span className="pass">
          <input
            name="password"
            type={show ? "text" : "password"}
            autoComplete="current-password"
            required
          />
          <button
            type="button"
            aria-label={show ? "Hide password" : "Show password"}
            onClick={() => toggle(!show)}
          >
            {show ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        </span>
      </label>
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={busy}>
        {busy ? "Signing in…" : "Sign in"} <ArrowRight size={18} />
      </button>
      <p>
        New here?{" "}
        <Link to="/register" state={state}>
          Create an account
        </Link>
      </p>
    </form>
  );
}
