import React, { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { apiService } from "../api/apiService";
import { Context } from "./shared";
export function UserProvider({ children }) {
  const [user, setUser] = useState(null),
    [loading, setLoading] = useState(true);
  const navigate = useNavigate();
  useEffect(() => {
    let active = true;
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    apiService
      .getCurrentUser()
      .then((data) => {
        if (active) setUser(data);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    const expired = () => setUser(null);
    window.addEventListener("session-ended", expired);
    return () => {
      active = false;
      window.removeEventListener("session-ended", expired);
    };
  }, []);
  const authenticate = async (operation, ...args) => {
    try {
      const result = await operation(...args);
      if (result.approvalStatus !== "PENDING") setUser(result.user);
      return { ...result, success: true };
    } catch (err) {
      return {
        success: false,
        message:
          err.response?.data?.message ||
          "Unable to reach the service. Please try again.",
      };
    }
  };
  const logout = useCallback(async () => {
    await apiService.logout();
    setUser(null);
    navigate("/login");
  }, [navigate]);
  return (
    <Context.Provider
      value={{
        user,
        logout,
        loading,
        login: (...args) => authenticate(apiService.login, ...args),
        register: (...args) => authenticate(apiService.register, ...args),
      }}
    >
      {loading ? <div className="boot">Opening Urban Resolve…</div> : children}
    </Context.Provider>
  );
}
