import React, { useEffect, useState } from "react";
import io from "socket.io-client";
import { useUser } from "./shared";

import { SocketContext } from "./shared";
export const SocketProvider = ({ children }) => {
  const { user } = useUser();
  const [socket, setSocket] = useState(null);

  useEffect(() => {
    if (user) {
      // Keep the session cookie on the frontend host through the HTTP rewrite.
      const newSocket = io({
        withCredentials: true,
        ...(import.meta.env.MODE === "vercel" && {
          transports: ["polling"],
          addTrailingSlash: false,
        }),
      });
      setSocket(newSocket);

      return () => {
        newSocket.close();
        setSocket(null);
      };
    }
  }, [user]);

  return (
    <SocketContext.Provider value={socket}>{children}</SocketContext.Provider>
  );
};
