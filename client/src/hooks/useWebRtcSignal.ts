import { useEffect, useRef, useState } from "react";
import type { InputSnapshot } from "@/types/controller";

export type WebRtcStatus = "idle" | "signaling" | "connecting" | "connected" | "failed";

interface SignalMessage {
  type: "signal_ready" | "offer" | "answer" | "ice";
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
  from?: string;
}

interface UseWebRtcOptions {
  enabled: boolean;
  signalingUrl: string;
  roomCode: string;
  iceServers: RTCIceServer[];
  onRemoteStream?: (stream: MediaStream) => void;
}

export function useWebRtcSignal({
  enabled,
  signalingUrl,
  roomCode,
  iceServers,
  onRemoteStream,
}: UseWebRtcOptions) {
  const [status, setStatus] = useState<WebRtcStatus>("idle");
  const dcRef = useRef<RTCDataChannel | null>(null);

  useEffect(() => {
    if (!enabled || !signalingUrl || !roomCode) {
      setStatus("idle");
      return;
    }

    let disposed = false;
    setStatus("signaling");

    const wsUrl = `${signalingUrl}?room=${encodeURIComponent(roomCode)}`;
    const ws = new WebSocket(wsUrl);
    const pc = new RTCPeerConnection({ iceServers });

    const dc = pc.createDataChannel("gamepad", { ordered: false, maxRetransmits: 0 });
    dcRef.current = dc;
    dc.onopen = () => {
      if (!disposed) setStatus("connected");
    };
    dc.onclose = () => {
      if (!disposed) setStatus("connecting");
    };

    pc.ontrack = (event) => {
      const stream = event.streams[0];
      if (stream && onRemoteStream) onRemoteStream(stream);
    };

    pc.onicecandidate = (event) => {
      if (event.candidate && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "ice", candidate: event.candidate.toJSON() }));
      }
    };

    pc.onconnectionstatechange = () => {
      if (disposed) return;
      if (pc.connectionState === "connected") setStatus("connected");
      else if (pc.connectionState === "failed" || pc.connectionState === "disconnected") {
        setStatus("failed");
      }
    };

    ws.onmessage = async (event: MessageEvent<string>) => {
      if (disposed) return;
      try {
        const msg = JSON.parse(event.data) as SignalMessage;
        if (msg.type === "signal_ready") {
          setStatus("connecting");
          const offer = await pc.createOffer({ offerToReceiveVideo: true });
          await pc.setLocalDescription(offer);
          ws.send(JSON.stringify({ type: "offer", sdp: offer }));
        } else if (msg.type === "answer" && msg.sdp) {
          await pc.setRemoteDescription(msg.sdp);
        } else if (msg.type === "offer" && msg.sdp) {
          await pc.setRemoteDescription(msg.sdp);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          ws.send(JSON.stringify({ type: "answer", sdp: answer }));
        } else if (msg.type === "ice" && msg.candidate) {
          await pc.addIceCandidate(msg.candidate);
        }
      } catch {
        setStatus("failed");
      }
    };

    ws.onerror = () => {
      if (!disposed) setStatus("failed");
    };

    return () => {
      disposed = true;
      dcRef.current = null;
      dc.close();
      pc.close();
      ws.close();
    };
  }, [enabled, signalingUrl, roomCode, iceServers, onRemoteStream]);

  const sendInputOverDataChannel = (snapshot: InputSnapshot): boolean => {
    const dc = dcRef.current;
    if (!dc || dc.readyState !== "open") return false;
    dc.send(JSON.stringify(snapshot));
    return true;
  };

  return { status, sendInputOverDataChannel };
}
