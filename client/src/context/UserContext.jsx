import React, { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { apiService } from "../api/apiService";
import { Context } from "./shared";
export function UserProvider({ children }) {
  const [user, setUser] = useState(null);
  const [connection, setConnection] = useState("checking");
  const [attempt, setAttempt] = useState(0);
  const navigate = useNavigate();
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const started = Date.now();
    let timer;
    let delay = 1500;
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    const slow = setTimeout(() => setConnection("connecting"), 2000);
    // Retry only the read-only session check. Never replay a form submission.
    async function restore() {
      try {
        const data = await apiService.getCurrentUser(signal);
        if (signal.aborted) return;
        clearTimeout(slow);
        setUser(data);
        setConnection("ready");
      } catch (error) {
        if (signal.aborted) return;
        clearTimeout(slow);
        const status = error.response?.status;
        if (status === 401) {
          setConnection("ready");
        } else if (
          (!status || [502, 503, 504].includes(status)) &&
          Date.now() - started < 120000
        ) {
          setConnection("connecting");
          timer = setTimeout(restore, delay);
          delay = Math.min(delay * 2, 10000);
        } else {
          setConnection("unavailable");
        }
      }
    }
    restore();
    const expired = () => setUser(null);
    window.addEventListener("session-ended", expired);
    return () => {
      controller.abort();
      clearTimeout(slow);
      clearTimeout(timer);
      window.removeEventListener("session-ended", expired);
    };
  }, [attempt]);
  const authenticate = async (action, data) => {
    try {
      const result = await apiService.authenticate(action, data);
      if (result.user) setUser(result.user);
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
        loading: connection !== "ready",
        connection,
        retryConnection: () => {
          setConnection("checking");
          setAttempt((value) => value + 1);
        },
        authenticate,
      }}
    >
      {children}
    </Context.Provider>
  );
}
