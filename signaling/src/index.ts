import { DurableObject } from "cloudflare:workers";

export interface Env {
  SIGNAL_ROOMS: DurableObjectNamespace<SignalRoom>;
  STUN_URL?: string;
  TURN_URL?: string;
  TURN_USERNAME?: string;
  TURN_CREDENTIAL?: string;
}

const ROOM_CODE_RE = /^[A-Z0-9-]{4,24}$/;

/**
 * Stateless relay room for WebRTC SDP/ICE negotiation.
 * Media and gamepad payloads flow peer-to-peer over DTLS and never touch this Worker.
 */
export class SignalRoom extends DurableObject<Env> {
  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected WebSocket upgrade", { status: 426 });
    }
    const url = new URL(request.url);
    const peerId = (url.searchParams.get("peer") || crypto.randomUUID().slice(0, 8)).slice(0, 24);
    const room = (url.searchParams.get("room") || "").toUpperCase();

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server, [peerId]);

    server.send(
      JSON.stringify({
        type: "signal_ready",
        room,
        peerId,
      }),
    );

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== "string") return;
    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(message) as Record<string, unknown>;
    } catch {
      return;
    }
    const sender = this.ctx.getTags(ws)[0] ?? "";
    const out = JSON.stringify({ ...payload, from: sender });
    for (const peer of this.ctx.getWebSockets()) {
      if (peer === ws) continue;
      try {
        peer.send(out);
      } catch {
        // Ignore dead sockets; close handler cleans them up.
      }
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    ws.close(1000, "closed");
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }

    if (url.pathname === "/ice-config") {
      const iceServers: Array<Record<string, unknown>> = [
        { urls: [env.STUN_URL || "stun:stun.l.google.com:19302"] },
      ];
      if (env.TURN_URL) {
        iceServers.push({
          urls: [env.TURN_URL],
          username: env.TURN_USERNAME || "",
          credential: env.TURN_CREDENTIAL || "",
        });
      }
      return Response.json({ iceServers }, { headers: cors });
    }

    if (url.pathname === "/ws") {
      const room = (url.searchParams.get("room") || "").trim().toUpperCase();
      if (!ROOM_CODE_RE.test(room)) {
        return new Response("Invalid room code", { status: 400, headers: cors });
      }
      const id = env.SIGNAL_ROOMS.idFromName(room);
      return env.SIGNAL_ROOMS.get(id).fetch(request);
    }

    return Response.json({ service: "tether-signaling", status: "ok" }, { headers: cors });
  },
};
