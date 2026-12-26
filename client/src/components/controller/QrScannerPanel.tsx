import { useEffect, useRef } from "react";
import jsQR from "jsqr";
import { parseHostTarget } from "@/lib/pairing";

const SCAN_INTERVAL_MS = 350;
const MAX_CANVAS_WIDTH = 640;

interface BarcodeDetectorLike {
  detect: (src: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
}

interface BarcodeWindow extends Window {
  BarcodeDetector?: new (opts: { formats: string[] }) => BarcodeDetectorLike;
}

interface QrScannerPanelProps {
  onDecoded: (targetUrl: string) => void;
  onError: (message: string) => void;
  onStop: () => void;
}

export function QrScannerPanel({ onDecoded, onError, onStop }: QrScannerPanelProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onDecodedRef = useRef(onDecoded);
  const onErrorRef = useRef(onError);
  const onStopRef = useRef(onStop);

  useEffect(() => {
    onDecodedRef.current = onDecoded;
    onErrorRef.current = onError;
    onStopRef.current = onStop;
  }, [onDecoded, onError, onStop]);

  useEffect(() => {
    let disposed = false;
    let matched = false;
    let stream: MediaStream | null = null;
    let timer: number | null = null;

    if (!navigator.mediaDevices?.getUserMedia) {
      onErrorRef.current("Camera unavailable in this browser. Enter host IP manually.");
      onStopRef.current();
      return;
    }

    const Detector = (window as BarcodeWindow).BarcodeDetector;
    const detector = Detector ? new Detector({ formats: ["qr_code"] }) : null;

    const handleRaw = (raw: string | undefined) => {
      if (!raw || matched || disposed) return;
      const target = parseHostTarget(raw);
      if (!target) {
        onErrorRef.current("QR code is not a valid Tether host URL.");
        return;
      }
      matched = true;
      onDecodedRef.current(target);
    };

    const decodeWithJsQr = (video: HTMLVideoElement) => {
      const canvas = canvasRef.current;
      if (!canvas || !video.videoWidth || !video.videoHeight) return;
      const scale = Math.min(1, MAX_CANVAS_WIDTH / video.videoWidth);
      const width = Math.max(1, Math.round(video.videoWidth * scale));
      const height = Math.max(1, Math.round(video.videoHeight * scale));
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, width, height);
      const frame = ctx.getImageData(0, 0, width, height);
      const code = jsQR(frame.data, frame.width, frame.height, {
        inversionAttempts: "attemptBoth",
      });
      if (code?.data) handleRaw(code.data);
    };

    const tick = () => {
      const video = videoRef.current;
      if (disposed || matched || !video || video.readyState < 2) return;
      if (detector) {
        void detector
          .detect(video)
          .then((codes) => {
            if (codes[0]?.rawValue) {
              handleRaw(codes[0].rawValue);
            } else {
              decodeWithJsQr(video);
            }
          })
          .catch(() => decodeWithJsQr(video));
        return;
      }
      decodeWithJsQr(video);
    };

    const start = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment" },
          audio: false,
        });
        if (disposed) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play();
        }
        timer = window.setInterval(tick, SCAN_INTERVAL_MS);
      } catch {
        if (!disposed) {
          onErrorRef.current("Camera permission denied or unavailable. Enter host IP manually.");
          onStopRef.current();
        }
      }
    };

    void start();
    return () => {
      disposed = true;
      if (timer !== null) window.clearInterval(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  return (
    <div className="relative overflow-hidden rounded-[2px] border border-(--border-strong) bg-(--bg-well)">
      <video
        ref={videoRef}
        muted
        playsInline
        className="h-40 w-full object-cover sm:h-48"
      />
      <canvas ref={canvasRef} className="hidden" aria-hidden="true" />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-4 rounded-[2px] border border-dashed border-(--text-primary)/60"
      />
    </div>
  );
}
