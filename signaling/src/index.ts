import { DurableObject } from "cloudflare:workers";

export interface Env {
  SIGNAL_ROOMS: DurableObjectNamespace<SignalRoom>;
  STUN_URL?: string;
  TURN_URL?: string;
  TURN_USERNAME?: string;
  TURN_CREDENTIAL?: string;
  ALLOWED_ORIGINS?: string;
}

type PeerRole = "host" | "player" | "admin";

interface RoomMetaRow {
  [key: string]: SqlStorageValue;
  room_code: string;
  host_hash: string;
  join_hash: string;
  admin_hash: string;
  host_name: string;
  created_at: number;
  updated_at: number;
}

interface CreateRoomBody {
  roomCode?: string;
  hostName?: string;
  hostToken?: string;
  joinToken?: string;
  adminToken?: string;
}

const ROOM_CODE_RE = /^[A-Z0-9-]{4,24}$/;
const TOKEN_MIN_LEN = 16;
const MAX_ROOM_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_AUDIT_ROWS = 50;
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX_ROOMS = 12;
const BASE32_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function corsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get("Origin") ?? "";
  const allowedRaw = env.ALLOWED_ORIGINS?.trim();
  let allowOrigin = "*";
  if (allowedRaw && origin) {
    const allowed = allowedRaw.split(",").map((s) => s.trim());
    allowOrigin = allowed.includes(origin) ? origin : allowed[0] ?? "*";
  }
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
  };
}

function randomCode(len: number): string {
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < len; i++) {
    out += BASE32_ALPHABET[bytes[i]! % BASE32_ALPHABET.length];
  }
  return out;
}

function generateRoomCode(): string {
  return `${randomCode(4)}-${randomCode(4)}`;
}

function generateSecretToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  let hex = "";
  for (const b of bytes) {
    hex += b.toString(16).padStart(2, "0");
  }
  return hex;
}

async function sha256Hex(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", data);
  const arr = new Uint8Array(digest);
  let out = "";
  for (const b of arr) {
    out += b.toString(16).padStart(2, "0");
  }
  return out;
}

function timingSafeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function isValidRole(value: string | null): value is PeerRole {
  return value === "host" || value === "player" || value === "admin";
}

function safeJsonSend(ws: WebSocket, payload: string | ArrayBuffer): boolean {
  try {
    ws.send(payload);
    return true;
  } catch {
    return false;
  }
}

/**
 * Per-room Durable Object backed by SQLite storage.
 * Stores SHA-256 token hashes and a bounded audit trail; relays auth-gated control,
 * WebRTC SDP/ICE signaling, host snapshots, and binary preview frames.
 */
export class SignalRoom extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS room_meta (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          room_code TEXT NOT NULL,
          host_hash TEXT NOT NULL,
          join_hash TEXT NOT NULL,
          admin_hash TEXT NOT NULL,
          host_name TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS room_events (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          created_at INTEGER NOT NULL,
          event TEXT NOT NULL,
          detail TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS rate_hits (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          ip_hash TEXT NOT NULL,
          created_at INTEGER NOT NULL
        );
      `);
    });
  }

  async checkRoomRateLimit(ipHash: string): Promise<boolean> {
    const cutoff = Date.now() - RATE_LIMIT_WINDOW_MS;
    this.ctx.storage.sql.exec("DELETE FROM rate_hits WHERE created_at < ?", cutoff);
    const row = this.ctx.storage.sql
      .exec<{ cnt: number }>("SELECT COUNT(*) AS cnt FROM rate_hits WHERE ip_hash = ?", ipHash)
      .one();
    if (row.cnt >= RATE_LIMIT_MAX_ROOMS) {
      return false;
    }
    this.ctx.storage.sql.exec(
      "INSERT INTO rate_hits (ip_hash, created_at) VALUES (?, ?)",
      ipHash,
      Date.now(),
    );
    return true;
  }

  private getMeta(): RoomMetaRow | null {
    const rows = this.ctx.storage.sql
      .exec<RoomMetaRow>("SELECT * FROM room_meta WHERE id = 1")
      .toArray();
    return rows[0] ?? null;
  }

  private logEvent(event: string, detail: string): void {
    const now = Date.now();
    this.ctx.storage.sql.exec(
      "INSERT INTO room_events (created_at, event, detail) VALUES (?, ?, ?)",
      now,
      event,
      detail.slice(0, 120),
    );
    this.ctx.storage.sql.exec(
      "DELETE FROM room_events WHERE id NOT IN (SELECT id FROM room_events ORDER BY id DESC LIMIT ?)",
      MAX_AUDIT_ROWS,
    );
  }

  private getPeersByRole(role: PeerRole): WebSocket[] {
    return this.ctx.getWebSockets(role);
  }

  private getPeerTag(ws: WebSocket): { role: PeerRole; peerId: string } {
    const tags = this.ctx.getTags(ws);
    const roleTag = tags.find((t) => isValidRole(t)) ?? "player";
    const peerTag = tags.find((t) => t.startsWith("peer:"))?.slice(5) ?? "";
    return { role: roleTag as PeerRole, peerId: peerTag };
  }

  private getStreamSubSet(ws: WebSocket): boolean {
    const att = ws.deserializeAttachment() as { streamSub?: boolean } | null;
    return att?.streamSub === true;
  }

  private async refreshExpiryAlarm(): Promise<void> {
    await this.ctx.storage.setAlarm(Date.now() + MAX_ROOM_AGE_MS);
  }

  async alarm(): Promise<void> {
    if (this.ctx.getWebSockets().length > 0) {
      await this.refreshExpiryAlarm();
      return;
    }
    this.ctx.storage.sql.exec("DELETE FROM room_events");
    this.ctx.storage.sql.exec("DELETE FROM room_meta");
  }

  async registerRoom(
    roomCode: string,
    hostName: string,
    hostToken?: string,
    joinToken?: string,
    adminToken?: string,
  ): Promise<{
    ok: boolean;
    status: number;
    error?: string;
    roomCode?: string;
    hostToken?: string;
    joinToken?: string;
    adminToken?: string;
  }> {
    const existing = this.getMeta();
    const safeName = (hostName || "Tether PC").trim().slice(0, 48) || "Tether PC";
    const now = Date.now();

    if (existing) {
      if (!hostToken || hostToken.length < TOKEN_MIN_LEN) {
        return { ok: false, status: 409, error: "Room already registered." };
      }
      const candidateHash = await sha256Hex(hostToken);
      if (!timingSafeHexEqual(candidateHash, existing.host_hash)) {
        return { ok: false, status: 403, error: "Invalid host token for existing room." };
      }
      const nextJoin = joinToken && joinToken.length >= TOKEN_MIN_LEN ? joinToken : undefined;
      const nextAdmin = adminToken && adminToken.length >= TOKEN_MIN_LEN ? adminToken : undefined;
      const joinHash = nextJoin ? await sha256Hex(nextJoin) : existing.join_hash;
      const adminHash = nextAdmin ? await sha256Hex(nextAdmin) : existing.admin_hash;

      this.ctx.storage.sql.exec(
        "UPDATE room_meta SET host_name = ?, join_hash = ?, admin_hash = ?, updated_at = ? WHERE id = 1",
        safeName,
        joinHash,
        adminHash,
        now,
      );
      await this.refreshExpiryAlarm();
      this.logEvent("room_refresh", safeName);
      return { ok: true, status: 200, roomCode, hostToken, joinToken: nextJoin, adminToken: nextAdmin };
    }

    const finalHost = hostToken && hostToken.length >= TOKEN_MIN_LEN ? hostToken : generateSecretToken();
    const finalJoin = joinToken && joinToken.length >= TOKEN_MIN_LEN ? joinToken : generateSecretToken();
    const finalAdmin = adminToken && adminToken.length >= TOKEN_MIN_LEN ? adminToken : generateSecretToken();

    const [hostHash, joinHash, adminHash] = await Promise.all([
      sha256Hex(finalHost),
      sha256Hex(finalJoin),
      sha256Hex(finalAdmin),
    ]);

    this.ctx.storage.sql.exec(
      "INSERT INTO room_meta (id, room_code, host_hash, join_hash, admin_hash, host_name, created_at, updated_at) VALUES (1, ?, ?, ?, ?, ?, ?, ?)",
      roomCode,
      hostHash,
      joinHash,
      adminHash,
      safeName,
      now,
      now,
    );
    await this.refreshExpiryAlarm();
    this.logEvent("room_created", safeName);
    return {
      ok: true,
      status: 201,
      roomCode,
      hostToken: finalHost,
      joinToken: finalJoin,
      adminToken: finalAdmin,
    };
  }

  async getPublicMeta(): Promise<{
    exists: boolean;
    roomCode?: string;
    hostName?: string;
    hostOnline: boolean;
    playerCount: number;
    adminCount: number;
  }> {
    const meta = this.getMeta();
    if (!meta) {
      return { exists: false, hostOnline: false, playerCount: 0, adminCount: 0 };
    }
    return {
      exists: true,
      roomCode: meta.room_code,
      hostName: meta.host_name,
      hostOnline: this.getPeersByRole("host").length > 0,
      playerCount: this.getPeersByRole("player").length,
      adminCount: this.getPeersByRole("admin").length,
    };
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected WebSocket upgrade", { status: 426 });
    }
    const url = new URL(request.url);
    const roleParam = url.searchParams.get("role");
    const role: PeerRole = isValidRole(roleParam) ? roleParam : "player";
    const token = (url.searchParams.get("token") ?? "").trim();
    const meta = this.getMeta();
    if (!meta) {
      return new Response("Room not found", { status: 404 });
    }
    if (!token) {
      return new Response("Missing token", { status: 401 });
    }

    const tokenHash = await sha256Hex(token);
    const expectedHash =
      role === "host"
        ? meta.host_hash
        : role === "admin"
          ? meta.admin_hash
          : meta.join_hash;
    // Allow host/admin tokens to access lower roles if explicitly desired? No: strict least privilege.
    if (!timingSafeHexEqual(tokenHash, expectedHash)) {
      return new Response("Invalid token", { status: 403 });
    }

    const rawPeer = url.searchParams.get("peer") || crypto.randomUUID().slice(0, 8);
    const peerId = role === "host" ? "host" : rawPeer.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24) || "peer";

    if (role === "host") {
      for (const oldHost of this.getPeersByRole("host")) {
        try {
          oldHost.close(4000, "replaced_by_new_host");
        } catch {
          // Ignore already-closing sockets.
        }
      }
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server, [role, `peer:${peerId}`]);
    server.serializeAttachment({ streamSub: false });
    await this.refreshExpiryAlarm();

    safeJsonSend(
      server,
      JSON.stringify({
        type: "signal_ready",
        room: meta.room_code,
        role,
        peerId,
        hostName: meta.host_name,
        hostOnline: role === "host" || this.getPeersByRole("host").length > 0,
      }),
    );

    if (role === "host") {
      this.logEvent("host_online", meta.host_name);
      const notice = JSON.stringify({ type: "host_status", online: true, hostName: meta.host_name });
      for (const peer of [...this.getPeersByRole("player"), ...this.getPeersByRole("admin")]) {
        safeJsonSend(peer, notice);
      }
    } else {
      this.logEvent(`${role}_join`, peerId);
      const hostNotice = JSON.stringify({ type: "peer_joined", role, peerId });
      for (const host of this.getPeersByRole("host")) {
        safeJsonSend(host, hostNotice);
      }
    }

    return new Response(null, { status: 101, webSocket: client });
  }

  private notifyStreamDemand(): void {
    const viewers = this.getPeersByRole("player").filter((ws) => this.getStreamSubSet(ws)).length;
    const msg = JSON.stringify({ type: "stream_demand", viewers });
    for (const host of this.getPeersByRole("host")) {
      safeJsonSend(host, msg);
    }
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const { role, peerId } = this.getPeerTag(ws);

    if (typeof message !== "string") {
      if (role !== "host") return;
      const view = new Uint8Array(message);
      if (view.length < 2 || view[0] !== 0x01) return;
      for (const player of this.getPeersByRole("player")) {
        if (this.getStreamSubSet(player)) {
          safeJsonSend(player, message);
        }
      }
      return;
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(message) as Record<string, unknown>;
    } catch {
      return;
    }
    const msgType = typeof parsed.type === "string" ? parsed.type : "";

    if (role === "player") {
      if (msgType === "stream_sub") {
        ws.serializeAttachment({ streamSub: Boolean(parsed.enabled) });
        this.notifyStreamDemand();
        return;
      }
      const wrapped = JSON.stringify({ ...parsed, from: peerId, role: "player" });
      for (const host of this.getPeersByRole("host")) {
        safeJsonSend(host, wrapped);
      }
      return;
    }

    if (role === "admin") {
      const wrapped = JSON.stringify({ ...parsed, from: peerId, role: "admin" });
      for (const host of this.getPeersByRole("host")) {
        safeJsonSend(host, wrapped);
      }
      return;
    }

    // Messages from host route by optional `to` peerId, or fan out by message type.
    const targetPeer = typeof parsed.to === "string" ? parsed.to : "";
    if (msgType === "host_state") {
      const out = JSON.stringify({ ...parsed, from: "host" });
      for (const admin of this.getPeersByRole("admin")) {
        safeJsonSend(admin, out);
      }
      return;
    }

    if (targetPeer) {
      const out = JSON.stringify({ ...parsed, from: "host" });
      for (const peer of this.ctx.getWebSockets(`peer:${targetPeer}`)) {
        safeJsonSend(peer, out);
      }
      return;
    }

    const out = JSON.stringify({ ...parsed, from: "host" });
    for (const peer of [...this.getPeersByRole("player"), ...this.getPeersByRole("admin")]) {
      safeJsonSend(peer, out);
    }
  }

  async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    const { role, peerId } = this.getPeerTag(ws);
    try {
      ws.close(code || 1000, "closed");
    } catch {
      // Ignore already-closed sockets.
    }

    if (role === "host") {
      const remaining = this.getPeersByRole("host").filter((h) => h !== ws);
      if (remaining.length === 0) {
        const notice = JSON.stringify({ type: "host_status", online: false });
        for (const peer of [...this.getPeersByRole("player"), ...this.getPeersByRole("admin")]) {
          safeJsonSend(peer, notice);
        }
      }
      return;
    }

    const hostNotice = JSON.stringify({ type: "peer_left", role, peerId });
    for (const host of this.getPeersByRole("host")) {
      safeJsonSend(host, hostNotice);
    }
    if (role === "player") {
      this.notifyStreamDemand();
    }
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const cors = corsHeaders(request, env);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }

    if (url.pathname === "/health" || url.pathname === "/") {
      return Response.json(
        { service: "tether-signaling", status: "ok", mode: "durable-objects-sqlite" },
        { headers: cors },
      );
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

    if (url.pathname === "/api/rooms" && request.method === "POST") {
      const clientIp = request.headers.get("CF-Connecting-IP") ?? "unknown";
      const ipHash = (await sha256Hex(clientIp)).slice(0, 24);
      const limiter = env.SIGNAL_ROOMS.get(env.SIGNAL_ROOMS.idFromName("__RATE_LIMIT__"));
      const allowed = await limiter.checkRoomRateLimit(ipHash);
      if (!allowed) {
        return Response.json(
          { error: "Too many room registrations. Try again later." },
          { status: 429, headers: cors },
        );
      }
      let body: CreateRoomBody;
      try {
        body = (await request.json()) as CreateRoomBody;
      } catch {
        return Response.json({ error: "Invalid JSON body" }, { status: 400, headers: cors });
      }
      const roomCode = (body.roomCode?.trim().toUpperCase() || generateRoomCode());
      if (!ROOM_CODE_RE.test(roomCode)) {
        return Response.json({ error: "Invalid room code format" }, { status: 400, headers: cors });
      }
      const stub = env.SIGNAL_ROOMS.get(env.SIGNAL_ROOMS.idFromName(roomCode));
      const res = await stub.registerRoom(
        roomCode,
        body.hostName ?? "Tether PC",
        body.hostToken,
        body.joinToken,
        body.adminToken,
      );
      if (!res.ok) {
        return Response.json({ error: res.error }, { status: res.status, headers: cors });
      }
      const wsBase = `${url.protocol === "https:" ? "wss:" : "ws:"}//${url.host}/ws`;
      return Response.json(
        {
          roomCode: res.roomCode,
          hostToken: res.hostToken,
          joinToken: res.joinToken,
          adminToken: res.adminToken,
          wsUrl: wsBase,
        },
        { status: res.status, headers: cors },
      );
    }

    const metaMatch = url.pathname.match(/^\/api\/rooms\/([A-Za-z0-9-]{4,24})\/meta$/);
    if (metaMatch && request.method === "GET") {
      const roomCode = metaMatch[1]!.toUpperCase();
      const stub = env.SIGNAL_ROOMS.get(env.SIGNAL_ROOMS.idFromName(roomCode));
      const meta = await stub.getPublicMeta();
      return Response.json(meta, { status: meta.exists ? 200 : 404, headers: cors });
    }

    if (url.pathname === "/ws") {
      const room = (url.searchParams.get("room") || "").trim().toUpperCase();
      if (!ROOM_CODE_RE.test(room)) {
        return new Response("Invalid room code", { status: 400, headers: cors });
      }
      const stub = env.SIGNAL_ROOMS.get(env.SIGNAL_ROOMS.idFromName(room));
      return stub.fetch(request);
    }

    return Response.json({ error: "Not found" }, { status: 404, headers: cors });
  },
};
