import React, { useState, useEffect } from "react";
import { NavLink, Link, Outlet, useLocation } from "react-router-dom";
import { LogOut, Menu, X, ArrowUpRight } from "lucide-react";
import { useUser, dashboard } from "../../context/shared";
import Bell from "../NotificationBell";
export default function Layout() {
  const { user, logout, connection, retryConnection } = useUser(),
    { pathname } = useLocation();
  const [open, toggle] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    toggle(false);
    window.scrollTo(0, 0);
    setError("");
  }, [pathname]);
  return (
    <div className="shell">
      <header className="top glass">
        <Link to="/" className="brand">
          <img src="/mark.svg" alt="" />
          Urban<span>Resolve</span>
        </Link>
        <nav className={open ? "shown" : ""}>
          <NavLink to="/" end>
            Overview
          </NavLink>
          <NavLink to="/transparency">Transparency</NavLink>
          {user && <NavLink to={dashboard(user.role)}>Dashboard</NavLink>}
          {user?.role === "User" && (
            <NavLink to="/report">Report issue</NavLink>
          )}
        </nav>
        <div className="controls">
          {user ? (
            <>
              <Bell />
              <button
                className="icon"
                title="Sign out"
                aria-label="Sign out"
                onClick={() =>
                  logout().catch(() =>
                    setError("Could not sign out. Please try again."),
                  )
                }
              >
                <LogOut size={19} />
              </button>
            </>
          ) : (
            <>
              <Link className="loginLink" to="/login">
                Sign in
              </Link>
              <Link className="soft" to="/register">
                Register <ArrowUpRight size={16} />
              </Link>
            </>
          )}
          <button
            className="mobile icon"
            aria-expanded={open}
            aria-label="Menu"
            onClick={() => toggle(!open)}
          >
            {open ? <X /> : <Menu />}
          </button>
        </div>
      </header>
      {connection === "connecting" && (
        <p role="status" className="connection-note">
          Connecting to city services… This can take a minute. We’ll retry automatically.
        </p>
      )}
      {connection === "unavailable" && (
        <div role="alert" className="connection-note">
          City services are temporarily unavailable.
          <button type="button" onClick={retryConnection}>Try again</button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      <main
        key={pathname}
        className={
          ["/", "/transparency"].includes(pathname)
            ? "overview"
            : pathname.includes("dashboard")
              ? "workspace"
              : "formpage"
        }
      >
        <Outlet />
      </main>
    </div>
  );
}
