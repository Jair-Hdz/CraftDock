import { useEffect, useRef } from "react";
import type { WsEvent } from "../../shared/types";
import { ensureBackendReady, getWsUrl } from "./backend";

export function useCraftDockWs(onEvent: (event: WsEvent) => void, enabled = true) {
  const wsRef = useRef<WebSocket | null>(null);
  const handlerRef = useRef(onEvent);
  handlerRef.current = onEvent;

  useEffect(() => {
    if (!enabled) {
      wsRef.current?.close();
      wsRef.current = null;
      return;
    }

    let closed = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      if (closed) return;
      const ws = new WebSocket(getWsUrl());
      wsRef.current = ws;

      ws.onmessage = (ev) => {
        try {
          const parsed = JSON.parse(String(ev.data)) as WsEvent;
          handlerRef.current(parsed);
        } catch {
          // ignore invalid frame
        }
      };

      ws.onclose = () => {
        if (!closed) {
          reconnectTimer = setTimeout(connect, 1800);
        }
      };
    };

    void ensureBackendReady().then(() => {
      if (!closed) connect();
    });

    return () => {
      closed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [enabled]);

  const subscribeConsole = (serverId: string) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "subscribe_console", serverId }));
    }
  };

  return { subscribeConsole };
}
