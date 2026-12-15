"use client";

import { startBackgroundTicker } from "./background-keepalive";

export type CameraBackgroundPresetId =
  | "none"
  | "blur_light"
  | "blur_strong"
  | "office_megavision"
  | "meeting_modern"
  | "studio_blue"
  | "nature_soft"
  | "custom";

export interface CameraBackgroundPresetOption {
  id: CameraBackgroundPresetId;
  label: string;
  swatchClass: string;
}

export const CAMERA_BACKGROUND_PRESETS: CameraBackgroundPresetOption[] = [
  { id: "none", label: "Normal", swatchClass: "bg-slate-800 border-slate-600" },
  {
    id: "blur_light",
    label: "Blur Ringan",
    swatchClass: "bg-gradient-to-br from-slate-500 to-slate-700 border-slate-400",
  },
  {
    id: "blur_strong",
    label: "Blur Kuat",
    swatchClass: "bg-gradient-to-br from-slate-600 to-slate-900 border-slate-400",
  },
  {
    id: "office_megavision",
    label: "Kantor Megavision",
    swatchClass: "bg-gradient-to-br from-blue-700 via-sky-600 to-indigo-900 border-blue-400",
  },
  {
    id: "meeting_modern",
    label: "Ruang Meeting",
    swatchClass: "bg-gradient-to-br from-amber-700 via-stone-700 to-slate-900 border-amber-400",
  },
  {
    id: "studio_blue",
    label: "Studio Biru",
    swatchClass: "bg-gradient-to-br from-indigo-600 via-blue-800 to-slate-950 border-indigo-400",
  },
  {
    id: "nature_soft",
    label: "Nuansa Teduh",
    swatchClass: "bg-gradient-to-br from-emerald-600 via-teal-700 to-slate-900 border-emerald-400",
  },
];

export interface VirtualBackgroundSelection {
  preset: CameraBackgroundPresetId;
  customImageUrl?: string | null;
}

type SegmenterLike = {
  segmentForVideo: (
    videoFrame: HTMLVideoElement,
    timestamp: number
  ) => {
    confidenceMasks?: Array<{
      width: number;
      height: number;
      getAsFloat32Array: () => Float32Array;
      close: () => void;
    }>;
    close: () => void;
  };
  getLabels: () => string[];
  close: () => void;
};

let cachedSegmenterPromise: Promise<{
  segmenter: SegmenterLike;
  maskIndex: number;
  invertMask: boolean;
} | null> | null = null;

async function getSharedSelfieSegmenter(): Promise<{
  segmenter: SegmenterLike;
  maskIndex: number;
  invertMask: boolean;
} | null> {
  if (typeof window === "undefined") return null;
  if (cachedSegmenterPromise) return cachedSegmenterPromise;

  cachedSegmenterPromise = (async () => {
    try {
      const visionMod = await import("@mediapipe/tasks-vision");
      const fileset = await visionMod.FilesetResolver.forVisionTasks("/mediapipe/wasm");

      let segmenter: SegmenterLike;
      try {
        segmenter = (await visionMod.ImageSegmenter.createFromOptions(fileset, {
          baseOptions: {
            modelAssetPath: "/mediapipe/selfie_segmenter.tflite",
            delegate: "GPU",
          },
          runningMode: "VIDEO",
          outputCategoryMask: false,
          outputConfidenceMasks: true,
        })) as unknown as SegmenterLike;
      } catch {
        // Fallback to CPU delegate if WebGL GPU delegate is unavailable
        segmenter = (await visionMod.ImageSegmenter.createFromOptions(fileset, {
          baseOptions: {
            modelAssetPath: "/mediapipe/selfie_segmenter.tflite",
            delegate: "CPU",
          },
          runningMode: "VIDEO",
          outputCategoryMask: false,
          outputConfidenceMasks: true,
        })) as unknown as SegmenterLike;
      }

      const labels = typeof segmenter.getLabels === "function" ? segmenter.getLabels() : [];
      let maskIndex = 0;
      let invertMask = false;
      if (labels.length >= 2) {
        const personIdx = labels.findIndex((l) => /person|selfie|foreground/i.test(l));
        maskIndex = personIdx >= 0 ? personIdx : 1;
      } else if (
        labels.length === 1 &&
        /background/i.test(labels[0]) &&
        !/person|selfie|foreground/i.test(labels[0])
      ) {
        invertMask = true;
      }

      return { segmenter, maskIndex, invertMask };
    } catch {
      cachedSegmenterPromise = null;
      return null;
    }
  })();

  return cachedSegmenterPromise;
}

function drawVirtualBackdropToCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  preset: CameraBackgroundPresetId,
  customImg: HTMLImageElement | null
): void {
  if (preset === "custom" && customImg && customImg.complete && customImg.naturalWidth > 0) {
    // Cover-crop custom image cleanly onto target canvas
    const imgRatio = customImg.naturalWidth / customImg.naturalHeight;
    const canvasRatio = w / h;
    let drawW = w;
    let drawH = h;
    let offsetX = 0;
    let offsetY = 0;
    if (imgRatio > canvasRatio) {
      drawW = h * imgRatio;
      offsetX = (w - drawW) / 2;
    } else {
      drawH = w / imgRatio;
      offsetY = (h - drawH) / 2;
    }
    ctx.drawImage(customImg, offsetX, offsetY, drawW, drawH);
    return;
  }

  if (preset === "office_megavision") {
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, "#0f172a");
    grad.addColorStop(0.55, "#1e3a8a");
    grad.addColorStop(1, "#0c4a6e");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle soft window illumination
    const glow = ctx.createRadialGradient(w * 0.18, h * 0.22, 10, w * 0.18, h * 0.22, w * 0.55);
    glow.addColorStop(0, "rgba(56, 189, 248, 0.35)");
    glow.addColorStop(1, "rgba(15, 23, 42, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    // Architectural glass panel dividers
    ctx.fillStyle = "rgba(255, 255, 255, 0.04)";
    ctx.fillRect(w * 0.08, 0, w * 0.22, h);
    ctx.fillRect(w * 0.72, 0, w * 0.18, h);

    // Subtle corner brand plate
    ctx.fillStyle = "rgba(255, 255, 255, 0.10)";
    ctx.fillRect(w * 0.04, h * 0.06, Math.min(200, w * 0.28), 32);
    ctx.fillStyle = "rgba(255, 255, 255, 0.78)";
    ctx.font = `700 ${Math.max(11, Math.round(h * 0.032))}px system-ui, sans-serif`;
    ctx.fillText("MEGAVISION • WORKSPACE", w * 0.055, h * 0.06 + 21);
    return;
  }

  if (preset === "meeting_modern") {
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, "#292524");
    grad.addColorStop(0.65, "#44403c");
    grad.addColorStop(1, "#1c1917");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Acoustic wood slat accents
    ctx.fillStyle = "rgba(217, 119, 6, 0.12)";
    for (let x = 0; x < w * 0.26; x += 18) {
      ctx.fillRect(x, 0, 8, h);
    }
    const warmLight = ctx.createRadialGradient(w * 0.78, h * 0.2, 8, w * 0.78, h * 0.2, w * 0.45);
    warmLight.addColorStop(0, "rgba(251, 191, 36, 0.22)");
    warmLight.addColorStop(1, "rgba(28, 25, 23, 0)");
    ctx.fillStyle = warmLight;
    ctx.fillRect(0, 0, w, h);
    return;
  }

  if (preset === "nature_soft") {
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, "#064e3b");
    grad.addColorStop(0.5, "#0f766e");
    grad.addColorStop(1, "#0f172a");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    const bokeh = ctx.createRadialGradient(w * 0.8, h * 0.25, 10, w * 0.8, h * 0.25, w * 0.5);
    bokeh.addColorStop(0, "rgba(110, 231, 183, 0.28)");
    bokeh.addColorStop(1, "rgba(6, 78, 59, 0)");
    ctx.fillStyle = bokeh;
    ctx.fillRect(0, 0, w, h);
    return;
  }

  // studio_blue & fallback
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, "#1e1b4b");
  grad.addColorStop(0.55, "#1d4ed8");
  grad.addColorStop(1, "#020617");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  const rim = ctx.createRadialGradient(w * 0.5, h * 0.45, 20, w * 0.5, h * 0.45, w * 0.55);
  rim.addColorStop(0, "rgba(96, 165, 250, 0.28)");
  rim.addColorStop(1, "rgba(2, 6, 23, 0)");
  ctx.fillStyle = rim;
  ctx.fillRect(0, 0, w, h);
}

/**
 * Real-time virtual background processor on raw webcam stream.
 * Uses local MediaPipe Selfie Segmentation (/mediapipe/wasm + .tflite) with zero external CDN calls.
 */
export class VirtualCameraBackgroundEngine {
  private sourceStream: MediaStream | null = null;
  private sourceVideo: HTMLVideoElement | null = null;
  private outputCanvas: HTMLCanvasElement | null = null;
  private outputCtx: CanvasRenderingContext2D | null = null;
  private fgCanvas: HTMLCanvasElement | null = null;
  private fgCtx: CanvasRenderingContext2D | null = null;
  private maskCanvas: HTMLCanvasElement | null = null;
  private maskCtx: CanvasRenderingContext2D | null = null;
  private bgCanvas: HTMLCanvasElement | null = null;
  private bgCtx: CanvasRenderingContext2D | null = null;
  private maskImageData: ImageData | null = null;

  private processedStream: MediaStream | null = null;
  private stopTicker: (() => void) | null = null;
  private selection: VirtualBackgroundSelection = { preset: "none" };
  private customImg: HTMLImageElement | null = null;
  private segmenterBundle: {
    segmenter: SegmenterLike;
    maskIndex: number;
    invertMask: boolean;
  } | null = null;
  private bgDirty = true;
  private lastTimestampMs = -1;
  private stopped = false;

  async start(
    rawCameraStream: MediaStream,
    selection: VirtualBackgroundSelection
  ): Promise<MediaStream> {
    this.stop();
    this.stopped = false;
    this.sourceStream = rawCameraStream;
    this.selection = selection;
    this.bgDirty = true;

    if (selection.preset === "none") {
      return rawCameraStream;
    }

    const videoTrack = rawCameraStream.getVideoTracks()[0];
    if (!videoTrack) return rawCameraStream;
    const settings = videoTrack.getSettings();
    const rawW = settings.width || 1280;
    const rawH = settings.height || 720;
    // Keep processing canvas locked to 16:9 (proportional to 1920x1080) without cropping source video
    const width = Math.min(Math.max(rawW >= 1280 ? 1280 : 960, 640), 1280);
    const height = Math.round((width * 9) / 16);
    const _srcAspect = rawW / Math.max(1, rawH);
    void _srcAspect;

    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.srcObject = rawCameraStream;
    await video.play().catch(() => undefined);

    const outCanvas = document.createElement("canvas");
    outCanvas.width = width;
    outCanvas.height = height;

    const fgCanvas = document.createElement("canvas");
    fgCanvas.width = width;
    fgCanvas.height = height;

    const bgCanvas = document.createElement("canvas");
    bgCanvas.width = width;
    bgCanvas.height = height;

    const maskCanvas = document.createElement("canvas");

    this.sourceVideo = video;
    this.outputCanvas = outCanvas;
    this.outputCtx = outCanvas.getContext("2d");
    this.fgCanvas = fgCanvas;
    this.fgCtx = fgCanvas.getContext("2d");
    this.bgCanvas = bgCanvas;
    this.bgCtx = bgCanvas.getContext("2d");
    this.maskCanvas = maskCanvas;
    this.maskCtx = maskCanvas.getContext("2d");

    if (selection.preset === "custom" && selection.customImageUrl) {
      this.loadCustomImage(selection.customImageUrl);
    }

    // Load local WASM segmenter (stays non-blocking with clean fallback)
    this.segmenterBundle = await getSharedSelfieSegmenter();
    if (this.stopped) {
      return rawCameraStream;
    }

    const captured = outCanvas.captureStream(24);
    this.processedStream = captured;

    const renderFrame = () => {
      if (this.stopped) return;
      this.processOneFrame();
    };

    renderFrame();
    this.stopTicker = startBackgroundTicker(renderFrame, Math.round(1000 / 24));
    return captured;
  }

  updateSelection(selection: VirtualBackgroundSelection): void {
    this.selection = selection;
    this.bgDirty = true;
    if (selection.preset === "custom" && selection.customImageUrl) {
      this.loadCustomImage(selection.customImageUrl);
    } else if (selection.preset !== "custom") {
      this.customImg = null;
    }
  }

  private loadCustomImage(url: string): void {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      this.bgDirty = true;
    };
    img.src = url;
    this.customImg = img;
  }

  private processOneFrame(): void {
    const video = this.sourceVideo;
    const outCtx = this.outputCtx;
    const outCanvas = this.outputCanvas;
    const fgCtx = this.fgCtx;
    const fgCanvas = this.fgCanvas;
    const bgCtx = this.bgCtx;
    const bgCanvas = this.bgCanvas;
    const maskCanvas = this.maskCanvas;
    const maskCtx = this.maskCtx;

    if (
      !video ||
      !outCtx ||
      !outCanvas ||
      !fgCtx ||
      !fgCanvas ||
      !bgCtx ||
      !bgCanvas ||
      !maskCanvas ||
      !maskCtx ||
      video.readyState < 2
    ) {
      return;
    }

    const w = outCanvas.width;
    const h = outCanvas.height;
    const { preset } = this.selection;

    const drawVideoContain = (
      targetCtx: CanvasRenderingContext2D,
      clearFirst = true
    ) => {
      if (clearFirst) {
        targetCtx.clearRect(0, 0, w, h);
      }
      const vw = video.videoWidth || w;
      const vh = video.videoHeight || h;
      const vRatio = vw / Math.max(1, vh);
      const cRatio = w / Math.max(1, h);
      let dw = w;
      let dh = h;
      let dx = 0;
      let dy = 0;
      if (Math.abs(vRatio - cRatio) > 0.02) {
        if (vRatio > cRatio) {
          dw = w;
          dh = w / vRatio;
          dy = (h - dh) / 2;
        } else {
          dh = h;
          dw = h * vRatio;
          dx = (w - dw) / 2;
        }
      }
      targetCtx.drawImage(video, dx, dy, dw, dh);
    };

    if (preset === "none") {
      drawVideoContain(outCtx, true);
      return;
    }

    const isBlurPreset = preset === "blur_light" || preset === "blur_strong";

    // Re-draw static backdrop when needed
    if (!isBlurPreset && this.bgDirty) {
      drawVirtualBackdropToCanvas(bgCtx, w, h, preset, this.customImg);
      this.bgDirty = false;
    }

    const bundle = this.segmenterBundle;
    if (!bundle) {
      // Fallback if segmenter unavailable: apply subtle soft blur or tinted frame without failing
      if (isBlurPreset) {
        outCtx.save();
        outCtx.filter = preset === "blur_strong" ? "blur(10px)" : "blur(5px)";
        drawVideoContain(outCtx, true);
        outCtx.restore();
      } else {
        outCtx.drawImage(bgCanvas, 0, 0, w, h);
        outCtx.save();
        outCtx.globalAlpha = 0.85;
        drawVideoContain(outCtx, false);
        outCtx.restore();
      }
      return;
    }

    let nowMs = Math.floor(performance.now());
    if (nowMs <= this.lastTimestampMs) {
      nowMs = this.lastTimestampMs + 1;
    }
    this.lastTimestampMs = nowMs;

    let result: ReturnType<SegmenterLike["segmentForVideo"]> | null = null;
    try {
      result = bundle.segmenter.segmentForVideo(video, nowMs);
      const masks = result?.confidenceMasks;
      if (!masks || masks.length === 0) {
        outCtx.drawImage(video, 0, 0, w, h);
        return;
      }

      const targetMask = masks[Math.min(bundle.maskIndex, masks.length - 1)];
      const mw = targetMask.width;
      const mh = targetMask.height;
      const conf = targetMask.getAsFloat32Array();

      if (maskCanvas.width !== mw || maskCanvas.height !== mh) {
        maskCanvas.width = mw;
        maskCanvas.height = mh;
        this.maskImageData = maskCtx.createImageData(mw, mh);
      }
      const imgData = this.maskImageData || maskCtx.createImageData(mw, mh);
      this.maskImageData = imgData;
      const data = imgData.data;

      for (let i = 0; i < conf.length; i++) {
        const rawProb = bundle.invertMask ? 1 - conf[i] : conf[i];
        // Smoothstep thresholding [0.24..0.72] reduces edge haloing cleanly
        const t = Math.min(1, Math.max(0, (rawProb - 0.24) / 0.48));
        const smooth = t * t * (3 - 2 * t);
        const alpha = Math.round(smooth * 255);
        const offset = i * 4;
        data[offset] = 255;
        data[offset + 1] = 255;
        data[offset + 2] = 255;
        data[offset + 3] = alpha;
      }
      maskCtx.putImageData(imgData, 0, 0);

      // Build background layer
      if (isBlurPreset) {
        outCtx.clearRect(0, 0, w, h);
        outCtx.save();
        outCtx.filter = preset === "blur_strong" ? "blur(18px)" : "blur(8px)";
        drawVideoContain(outCtx, false);
        outCtx.restore();
      } else {
        outCtx.drawImage(bgCanvas, 0, 0, w, h);
      }

      // Cut out foreground person onto fgCanvas without cropping edges
      fgCtx.save();
      fgCtx.clearRect(0, 0, w, h);
      drawVideoContain(fgCtx, false);
      fgCtx.globalCompositeOperation = "destination-in";
      fgCtx.imageSmoothingEnabled = true;
      const vw = video.videoWidth || w;
      const vh = video.videoHeight || h;
      const vRatio = vw / Math.max(1, vh);
      const cRatio = w / Math.max(1, h);
      let dw = w;
      let dh = h;
      let dx = 0;
      let dy = 0;
      if (Math.abs(vRatio - cRatio) > 0.02) {
        if (vRatio > cRatio) {
          dh = w / vRatio;
          dy = (h - dh) / 2;
        } else {
          dw = h * vRatio;
          dx = (w - dw) / 2;
        }
      }
      fgCtx.drawImage(maskCanvas, dx, dy, dw, dh);
      fgCtx.restore();

      outCtx.drawImage(fgCanvas, 0, 0, w, h);
    } catch {
      drawVideoContain(outCtx, true);
    } finally {
      if (result) {
        if (result.confidenceMasks) {
          for (const m of result.confidenceMasks) {
            try {
              m.close();
            } catch {
              // ignore
            }
          }
        }
        try {
          result.close();
        } catch {
          // ignore
        }
      }
    }
  }

  getProcessedVideoTrack(): MediaStreamTrack | null {
    return this.processedStream?.getVideoTracks()[0] || null;
  }

  stop(): void {
    this.stopped = true;
    if (this.stopTicker !== null) {
      this.stopTicker();
      this.stopTicker = null;
    }
    if (this.processedStream) {
      this.processedStream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      this.processedStream = null;
    }
    if (this.sourceVideo) {
      this.sourceVideo.srcObject = null;
      this.sourceVideo = null;
    }
    this.sourceStream = null;
    this.outputCanvas = null;
    this.outputCtx = null;
    this.fgCanvas = null;
    this.fgCtx = null;
    this.bgCanvas = null;
    this.bgCtx = null;
    this.maskCanvas = null;
    this.maskCtx = null;
    this.maskImageData = null;
  }
}
