import jsQR from 'jsqr';
import { useEffect, useRef, useState } from 'react';
import { isRangarangTicketQr } from '../bookings/ticket-payload';
import { ErrorMessage } from '../ui';

type ScanState = 'opening' | 'scanning' | 'denied' | 'unavailable' | 'invalid';

function readFrame(video: HTMLVideoElement, canvas: HTMLCanvasElement, context: CanvasRenderingContext2D): string | undefined {
  if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;
  const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
  const width = Math.max(1, Math.round(video.videoWidth * scale));
  const height = Math.max(1, Math.round(video.videoHeight * scale));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  context.drawImage(video, 0, 0, width, height);
  const frame = context.getImageData(0, 0, width, height);
  return jsQR(frame.data, width, height, { inversionAttempts: 'dontInvert' })?.data;
}

function stopTracks(stream: MediaStream) {
  for (const track of stream.getTracks()) track.stop();
}

export default function CheckInScanner({ onScan }: { onScan(payload: string): void }) {
  const preview = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<ScanState>('opening');

  useEffect(() => {
    const video = preview.current;
    if (!video) return;
    const media = navigator.mediaDevices;
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!media?.getUserMedia || !context) {
      setState('unavailable');
      return;
    }

    let disposed = false;
    let stream: MediaStream | null = null;
    let timer: number | undefined;

    function stop() {
      disposed = true;
      window.clearInterval(timer);
      if (stream) stopTracks(stream);
      stream = null;
      if (video) video.srcObject = null;
    }

    async function startCamera(videoElement: HTMLVideoElement, pixels: CanvasRenderingContext2D) {
      try {
        const opened = await media.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' } } });
        if (disposed) {
          stopTracks(opened);
          return;
        }
        stream = opened;
        videoElement.srcObject = stream;
        await videoElement.play();
        if (disposed) return;
        setState('scanning');
        timer = window.setInterval(() => {
          let payload: string | undefined;
          try {
            payload = readFrame(videoElement, canvas, pixels);
          } catch {
            stop();
            setState('unavailable');
            return;
          }
          if (!payload) return;
          if (!isRangarangTicketQr(payload)) {
            setState('invalid');
            return;
          }
          stop();
          onScan(payload);
        }, 180);
      } catch (failure) {
        if (disposed) return;
        stop();
        setState(failure instanceof DOMException && failure.name === 'NotAllowedError' ? 'denied' : 'unavailable');
      }
    }

    void startCamera(video, context);
    return stop;
  }, [onScan]);

  return (
    <div className="flex flex-col gap-2">
      <video ref={preview} aria-label="Camera preview" muted playsInline
        hidden={state === 'denied' || state === 'unavailable'} className="aspect-[4/3] w-full rounded-xl bg-ink-900 object-contain" />
      {state === 'opening' && <p role="status" className="text-ink-600">Opening camera…</p>}
      {state === 'scanning' && <p className="text-ink-600">Hold the ticket QR code in view.</p>}
      {state === 'denied' && <ErrorMessage>Camera permission was denied. Use the booking reference instead.</ErrorMessage>}
      {state === 'unavailable' && <ErrorMessage>Camera unavailable. Use the booking reference instead.</ErrorMessage>}
      {state === 'invalid' && <ErrorMessage>Invalid ticket. Scan a Rangarang ticket or use its booking reference.</ErrorMessage>}
    </div>
  );
}
