import { useEffect, useRef, useState, type PointerEvent } from "react";
import { GlassButton } from "@hungernet/ui/components";

const OUTPUT_SIZE = 512;
const DEFAULT_VIEW_SIZE = 280;
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

export function AvatarUpload({
  disabled,
  onUpload,
}: {
  disabled: boolean;
  onUpload: (file: File, onProgress: (percent: number) => void) => Promise<void>;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const dragStart = useRef<{ pointerX: number; pointerY: number; x: number; y: number } | null>(null);
  const [source, setSource] = useState<File | null>(null);
  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [dimensions, setDimensions] = useState<{ width: number; height: number } | null>(null);
  const [viewSize, setViewSize] = useState(DEFAULT_VIEW_SIZE);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!source) {
      setSourceUrl(null);
      return;
    }
    const url = URL.createObjectURL(source);
    setSourceUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [source]);

  const scale = dimensions
    ? Math.max(viewSize / dimensions.width, viewSize / dimensions.height) * zoom
    : 1;
  const imageWidth = (dimensions?.width ?? viewSize) * scale;
  const imageHeight = (dimensions?.height ?? viewSize) * scale;

  function chooseFile(file?: File) {
    if (!file) return;
    if (file.size > MAX_UPLOAD_BYTES) {
      setError("This file is too large. Choose an image up to 5 MB.");
      return;
    }
    setError("");
    setSource(file);
    setDimensions(null);
    setOffset({ x: 0, y: 0 });
    setZoom(1);
  }

  function moveCrop(event: PointerEvent<HTMLDivElement>) {
    if (!dragStart.current) return;
    const maxX = Math.max(0, (imageWidth - viewSize) / 2);
    const maxY = Math.max(0, (imageHeight - viewSize) / 2);
    setOffset({
      x: Math.max(-maxX, Math.min(maxX, dragStart.current.x + event.clientX - dragStart.current.pointerX)),
      y: Math.max(-maxY, Math.min(maxY, dragStart.current.y + event.clientY - dragStart.current.pointerY)),
    });
  }

  async function uploadCrop() {
    const image = imageRef.current;
    if (!image || !dimensions || uploading) return;

    const canvas = document.createElement("canvas");
    canvas.width = OUTPUT_SIZE;
    canvas.height = OUTPUT_SIZE;
    const context = canvas.getContext("2d");
    if (!context) {
      setError("Your browser could not prepare this image.");
      return;
    }

    const sourceSize = viewSize / scale;
    const sourceX = (dimensions.width - sourceSize) / 2 - offset.x / scale;
    const sourceY = (dimensions.height - sourceSize) / 2 - offset.y / scale;
    context.drawImage(image, sourceX, sourceY, sourceSize, sourceSize, 0, 0, OUTPUT_SIZE, OUTPUT_SIZE);

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) {
      setError("Your browser could not prepare this image.");
      return;
    }

    setUploading(true);
    setProgress(0);
    setError("");
    try {
      await onUpload(new File([blob], "avatar.png", { type: "image/png" }), setProgress);
      setSource(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not upload this image.");
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="avatar-upload-control">
      <input
        ref={inputRef}
        className="avatar-upload-input"
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        disabled={disabled || uploading}
        onChange={(event) => {
          chooseFile(event.currentTarget.files?.[0]);
          event.currentTarget.value = "";
        }}
      />
      <GlassButton
        variant="secondary"
        size="sm"
        disabled={disabled || uploading}
        onClick={() => inputRef.current?.click()}
      >
        Choose image
      </GlassButton>
      <span className="site-meta">PNG, JPEG, WebP, or GIF · up to 5 MB</span>

      {sourceUrl && (
        <section className="avatar-crop" aria-label="Crop profile picture">
          <div
            ref={frameRef}
            className="avatar-crop-frame"
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              dragStart.current = {
                pointerX: event.clientX,
                pointerY: event.clientY,
                x: offset.x,
                y: offset.y,
              };
            }}
            onPointerMove={moveCrop}
            onPointerUp={() => { dragStart.current = null; }}
            onPointerCancel={() => { dragStart.current = null; }}
          >
            <img
              ref={imageRef}
              src={sourceUrl}
              alt="Crop preview"
              draggable={false}
              style={{
                width: imageWidth,
                height: imageHeight,
                transform: `translate(-50%, -50%) translate(${offset.x}px, ${offset.y}px)`,
              }}
              onLoad={(event) => {
                const image = event.currentTarget;
                setDimensions({ width: image.naturalWidth, height: image.naturalHeight });
                setViewSize(frameRef.current?.clientWidth || DEFAULT_VIEW_SIZE);
              }}
            />
          </div>
          <label className="avatar-crop-zoom">
            <span>Zoom</span>
            <input
              type="range"
              min="1"
              max="3"
              step="0.01"
              value={zoom}
              disabled={uploading}
              onChange={(event) => {
                const nextZoom = Number(event.currentTarget.value);
                const nextScale = dimensions
                  ? Math.max(viewSize / dimensions.width, viewSize / dimensions.height) * nextZoom
                  : 1;
                const maxX = Math.max(0, (dimensions.width * nextScale - viewSize) / 2);
                const maxY = Math.max(0, (dimensions.height * nextScale - viewSize) / 2);
                setZoom(nextZoom);
                setOffset((current) => ({
                  x: Math.max(-maxX, Math.min(maxX, current.x)),
                  y: Math.max(-maxY, Math.min(maxY, current.y)),
                }));
              }}
            />
          </label>
          {uploading && (
            <div className="file-upload-progress" role="progressbar" aria-label="Avatar upload progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
              <span style={{ width: `${progress}%` }} />
            </div>
          )}
          {error && <p className="site-error" role="alert">{error}</p>}
          <div className="avatar-crop-actions">
            <GlassButton variant="ghost" size="sm" disabled={uploading} onClick={() => setSource(null)}>
              Cancel
            </GlassButton>
            <GlassButton variant="primary" size="sm" disabled={disabled || uploading || !dimensions} onClick={() => void uploadCrop()}>
              {uploading ? "Uploading…" : "Use this crop"}
            </GlassButton>
          </div>
        </section>
      )}
      {!sourceUrl && error && <p className="site-error" role="alert">{error}</p>}
    </div>
  );
}