import { createContext, useContext } from "react";
export const Context = createContext(null);
export const SocketContext = createContext(null);
export const useUser = () => useContext(Context);
export const useSocket = () => useContext(SocketContext);
export const dashboard = (role) =>
  role === "Admin"
    ? "/dashboard/admin"
    : role === "User"
      ? "/dashboard/citizen"
      : "/dashboard/staff";
