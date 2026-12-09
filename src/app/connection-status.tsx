"use client";

import { useEffect, useState } from "react";
import { openSocket } from "../client/socket";
import { texts } from "../texts";

type Status = "connecting" | "connected" | "disconnected";

/** Shows whether the WebSocket works, using the server's `echo` message. */
export function ConnectionStatus() {
  const [status, setStatus] = useState<Status>("connecting");

  useEffect(() => {
    const ws = openSocket((message) => {
      if (message.type === "echo") setStatus("connected");
    });
    ws.addEventListener("open", () => ws.send(JSON.stringify({ type: "echo", payload: "ping" })));
    ws.addEventListener("close", () => setStatus("disconnected"));
    return () => ws.close();
  }, []);

  return (
    <p className="status" data-status={status}>
      {texts.connection[status]}
    </p>
  );
}
