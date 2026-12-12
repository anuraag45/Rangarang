import { act, screen, waitFor } from '@testing-library/react';
import qrcode from 'qrcode-generator';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBackend } from './support/fake-backend';
import { renderApp } from './support/render-app';
import { signedInAs } from './support/signed-in';

const lookupPath = '/api/admin/check-ins/lookup';
const qr = 'rangarang:ticket:v1:70ed8327-90de-4e1d-aacb-a6e85959007c';
const result = {
  reference: 'RR-31', bookingStatus: 'confirmed', tickets: 3, attendance: null,
  event: { name: 'Indie Night', venue: 'Phoenix Arena, Pune', startsAt: '2035-03-15T14:00:00.000Z' },
};
const originalMedia = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');

function camera(getUserMedia: ReturnType<typeof vi.fn>) {
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
}

function fakeStream() {
  const stop = vi.fn();
  return { stop, stream: { getTracks: () => [{ stop }] } as unknown as MediaStream };
}

function canvasCapture(frame?: ImageData) {
  const capture = { drawImage: vi.fn(), getImageData: vi.fn().mockReturnValue(frame) };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(capture as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  if (frame) {
    vi.spyOn(HTMLMediaElement.prototype, 'readyState', 'get').mockReturnValue(4);
    vi.spyOn(HTMLVideoElement.prototype, 'videoWidth', 'get').mockReturnValue(frame.width);
    vi.spyOn(HTMLVideoElement.prototype, 'videoHeight', 'get').mockReturnValue(frame.height);
  }
  return capture;
}

function qrFrame(payload: string): ImageData {
  const code = qrcode(0, 'M');
  code.addData(payload);
  code.make();
  const scale = 6;
  const border = 4;
  const width = (code.getModuleCount() + border * 2) * scale;
  const data = new Uint8ClampedArray(width * width * 4).fill(255);
  for (let y = 0; y < width; y++) {
    for (let x = 0; x < width; x++) {
      const column = Math.floor(x / scale) - border;
      const row = Math.floor(y / scale) - border;
      if (row < 0 || column < 0 || row >= code.getModuleCount() || column >= code.getModuleCount()) continue;
      if (code.isDark(row, column)) {
        const offset = (y * width + x) * 4;
        data.fill(0, offset, offset + 3);
      }
    }
  }
  return { data, width, height: width, colorSpace: 'srgb' };
}

describe('organizer QR camera', () => {
  beforeEach(() => {
    signedInAs({ sub: '1', role: 'admin' });
  });

  afterEach(() => {
    if (originalMedia) Object.defineProperty(navigator, 'mediaDevices', originalMedia);
    else Reflect.deleteProperty(navigator, 'mediaDevices');
    vi.restoreAllMocks();
  });

  it('requests camera only when opened and offers manual lookup after permission denial', async () => {
    const get = vi.fn().mockRejectedValue(new DOMException('Denied', 'NotAllowedError'));
    camera(get);
    canvasCapture();
    const backend = fakeBackend({ [`POST ${lookupPath}`]: { status: 200, body: result } });
    const { user } = renderApp('/admin/check-in');
    expect(get).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Scan QR code' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/camera permission was denied.*booking reference/i);
    expect(get).toHaveBeenCalledWith({ audio: false, video: { facingMode: { ideal: 'environment' } } });
    await user.type(screen.getByLabelText('Booking reference'), 'RR-31');
    await user.click(screen.getByRole('button', { name: 'Look up ticket' }));
    expect(await screen.findByText('Valid ticket', { exact: true })).toBeInTheDocument();
    expect(backend.requestsTo(lookupPath)[0]?.body).toEqual({ identifier: 'RR-31' });
  });

  it('stops the active track when the scanner closes or the dashboard unmounts', async () => {
    const first = fakeStream();
    const second = fakeStream();
    camera(vi.fn().mockResolvedValueOnce(first.stream).mockResolvedValueOnce(second.stream));
    canvasCapture();
    fakeBackend({ 'GET /api/events': { status: 200, body: [] } });
    const { user } = renderApp('/admin/check-in');
    await user.click(screen.getByRole('button', { name: 'Scan QR code' }));
    await waitFor(() => expect((screen.getByLabelText('Camera preview') as HTMLVideoElement).srcObject).toBe(first.stream));
    await user.click(screen.getByRole('button', { name: 'Close scanner' }));
    expect(first.stop).toHaveBeenCalledOnce();
    expect(screen.queryByLabelText('Camera preview')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Scan QR code' }));
    await waitFor(() => expect((screen.getByLabelText('Camera preview') as HTMLVideoElement).srcObject).toBe(second.stream));
    await user.click(screen.getByRole('link', { name: 'Events', exact: true }));
    expect(await screen.findByRole('heading', { name: 'Upcoming events' })).toBeInTheDocument();
    expect(second.stop).toHaveBeenCalledOnce();
  });

  it('stops a camera stream that arrives after the scanner has closed', async () => {
    const late = fakeStream();
    let resolve!: (stream: MediaStream) => void;
    const permission = new Promise<MediaStream>((settle) => { resolve = settle; });
    const get = vi.fn().mockReturnValue(permission);
    camera(get);
    canvasCapture();
    fakeBackend({});
    const { user } = renderApp('/admin/check-in');
    await user.click(screen.getByRole('button', { name: 'Scan QR code' }));
    await waitFor(() => expect(get).toHaveBeenCalledOnce());
    await user.click(screen.getByRole('button', { name: 'Close scanner' }));
    await act(async () => resolve(late.stream));
    expect(late.stop).toHaveBeenCalledOnce();
    expect(screen.queryByLabelText('Camera preview')).toBeNull();
  });

  it('decodes one Rangarang QR locally and only looks up the ticket until an admin confirms', async () => {
    const active = fakeStream();
    camera(vi.fn().mockResolvedValue(active.stream));
    const capture = canvasCapture(qrFrame(qr));
    const backend = fakeBackend({ [`POST ${lookupPath}`]: { status: 200, body: result } });
    const { user } = renderApp('/admin/check-in');
    await user.click(screen.getByRole('button', { name: 'Scan QR code' }));
    expect(await screen.findByText('Valid ticket', { exact: true })).toBeInTheDocument();
    expect(capture.drawImage).toHaveBeenCalled();
    expect(active.stop).toHaveBeenCalledOnce();
    expect(backend.requests).toHaveLength(1);
    expect(backend.requests[0]).toMatchObject({ path: lookupPath, body: { identifier: qr } });
    expect(screen.getByLabelText('Booking reference')).toHaveValue('RR-31');
    expect(screen.getByRole('button', { name: 'Confirm check-in' })).toBeEnabled();
  });

  it('keeps unrelated QR values off the network', async () => {
    const active = fakeStream();
    camera(vi.fn().mockResolvedValue(active.stream));
    canvasCapture(qrFrame('https://example.test/some-qr'));
    const backend = fakeBackend({});
    const { user } = renderApp('/admin/check-in');
    await user.click(screen.getByRole('button', { name: 'Scan QR code' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid ticket.');
    expect(backend.requests).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Close scanner' }));
    expect(active.stop).toHaveBeenCalledOnce();
  });
});
