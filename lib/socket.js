"use client";

import { io } from "socket.io-client";

const socketUrl = process.env.NEXT_PUBLIC_SOCKET_URL || undefined;

async function getSocketAuth(callback) {
  try {
    const response = await fetch("/api/socket-token", {
      cache: "no-store",
    });
    const data = await response.json();

    callback({
      token: response.ok ? data.token : "",
    });
  } catch {
    callback({ token: "" });
  }
}

export const socket = io(socketUrl, {
  path: "/api/socket",
  autoConnect: false,
  auth: getSocketAuth,
});
