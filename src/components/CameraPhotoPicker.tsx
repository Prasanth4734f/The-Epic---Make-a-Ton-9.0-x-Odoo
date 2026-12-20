"use client";

import React, { useEffect, useRef, useState } from "react";
import { Camera, RefreshCw, Upload, X } from "lucide-react";

export function CameraPhotoPicker({
  file,
  onChange,
  label,
  lang = "en",
}: {
  file: File | null;
  onChange: (file: File | null) => void;
  label: string;
  lang?: "en" | "hi";
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const captureInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!file) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const stopStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraOpen(false);
  };

  useEffect(() => {
    return () => stopStream();
  }, []);

  const openCamera = async () => {
    setCameraError(null);
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      captureInputRef.current?.click();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOpen(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 50);
    } catch {
      setCameraError(
        lang === "hi"
          ? "कैमरा अनुमति नहीं मिली — फ़ाइल चुनने का विकल्प उपयोग करें।"
          : "Camera permission unavailable — falling back to device camera/file picker."
      );
      captureInputRef.current?.click();
    }
  };

  const captureFrame = () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0) return;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const captured = new File([blob], `camera-${Date.now()}.jpg`, { type: "image/jpeg" });
        onChange(captured);
        stopStream();
      },
      "image/jpeg",
      0.88
    );
  };

  return (
    <div className="space-y-2">
      <label className="dharti-label mb-0">{label}</label>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => onChange(e.target.files?.[0] || null)}
      />
      <input
        ref={captureInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => onChange(e.target.files?.[0] || null)}
      />

      {!cameraOpen && (
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="dharti-btn-secondary py-2.5 text-xs justify-center"
          >
            <Upload className="w-3.5 h-3.5" />
            {lang === "hi" ? "फ़ाइल अपलोड" : "Upload File"}
          </button>
          <button
            type="button"
            onClick={openCamera}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-forest-900 hover:bg-forest-800 text-limeaccent-300 font-bold py-2.5 px-3 text-xs transition"
          >
            <Camera className="w-3.5 h-3.5" />
            {lang === "hi" ? "कैमरा खोलें" : "Use Camera"}
          </button>
        </div>
      )}

      {cameraError && (
        <div className="p-2 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
          {cameraError}
        </div>
      )}

      {cameraOpen && (
        <div className="space-y-2 rounded-xl border border-forest-300 bg-forest-950 p-2">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="w-full max-h-56 rounded-lg object-cover bg-black"
          />
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={stopStream}
              className="rounded-xl bg-white/15 hover:bg-white/25 text-white font-bold py-2 text-xs inline-flex items-center justify-center gap-1"
            >
              <X className="w-3.5 h-3.5" /> {lang === "hi" ? "बंद करें" : "Cancel"}
            </button>
            <button
              type="button"
              onClick={captureFrame}
              className="dharti-btn-lime py-2 text-xs justify-center"
            >
              <Camera className="w-3.5 h-3.5" /> {lang === "hi" ? "फ़ोटो लें" : "Capture Photo"}
            </button>
          </div>
        </div>
      )}

      {previewUrl && !cameraOpen && (
        <div className="relative rounded-xl border border-emerald-200 bg-emerald-50/60 p-2 flex items-center gap-3">
          <img
            src={previewUrl}
            alt="Selected preview"
            className="h-14 w-14 rounded-lg object-cover border border-cream-300 shrink-0"
          />
          <div className="min-w-0 flex-1 text-[11px]">
            <div className="font-bold text-emerald-900 truncate">{file?.name}</div>
            <div className="text-emerald-700">
              {lang === "hi" ? "अपलोड के लिए तैयार" : "Ready to upload"}
            </div>
          </div>
          <button
            type="button"
            onClick={() => onChange(null)}
            className="p-1.5 rounded-lg text-charcoal-500 hover:bg-red-100 hover:text-red-700 transition"
            title={lang === "hi" ? "हटाएं" : "Remove"}
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
