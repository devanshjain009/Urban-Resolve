import React, { lazy, Suspense } from "react";
import { Routes, Route, Navigate, useLocation } from "react-router-dom";
import { useUser, dashboard } from "./context/shared";
import { SocketProvider } from "./context/SocketContext";
import Layout from "./components/layout/Layout";
import Home from "./pages/HomePage";
import Login from "./pages/LoginPage";
import Register from "./pages/RegisterPage";
const Report = lazy(() => import("./pages/ComplaintForm"));
const Citizen = lazy(() => import("./pages/dashboard/CitizenDashboard"));
const Staff = lazy(() => import("./pages/dashboard/StaffDashboard"));
const Admin = lazy(() => import("./pages/dashboard/AdminDashboard"));
export default function App() {
  const { user } = useUser(),
    location = useLocation();
  const guard = (roles, view) =>
    !user ? (
      <Navigate to="/login" state={{ from: location.pathname }} replace />
    ) : roles.includes(user.role) ? (
      view
    ) : (
      <Navigate to={dashboard(user.role)} replace />
    );
  return (
    <SocketProvider>
      <Suspense fallback={<div className="boot">Loading…</div>}>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<Home />} />
            <Route path="transparency" element={<Home details />} />
            <Route path="report" element={guard(["User"], <Report />)} />
            <Route
              path="dashboard"
              element={
                <Navigate to={user ? dashboard(user.role) : "/login"} replace />
              }
            />
            <Route
              path="dashboard/citizen"
              element={guard(["User"], <Citizen />)}
            />
            <Route
              path="dashboard/admin"
              element={guard(["Admin"], <Admin />)}
            />
            <Route
              path="dashboard/staff"
              element={guard(["Staff", "Builder"], <Staff />)}
            />
            <Route path="login" element={<Login />} />
            <Route path="register" element={<Register />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </Suspense>
    </SocketProvider>
  );
}
