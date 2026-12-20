import { Button, Callout, Dialog, DialogClose } from "@hungernet/ui";
import { ImageUp, ZoomIn, ZoomOut } from "lucide-react";
import { Slider } from "radix-ui";
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

const OUTPUT_SIZE = 512;
const VIEW_SIZE = 280;
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export const AVATAR_TYPES = "image/png,image/jpeg,image/webp,image/gif";

export interface AvatarCropperProps {
  disabled?: boolean;
  onUpload: (file: File, onProgress: (percent: number) => void) => Promise<void>;
  onError: (message: string) => void;
}

/** "Change picture" button → crop dialog (drag to position, zoom slider, arrow keys) → upload. */
export function AvatarCropper({ disabled, onUpload, onError }: AvatarCropperProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const dragStart = useRef<{ pointerX: number; pointerY: number; x: number; y: number } | null>(null);
  const [source, setSource] = useState<File | null>(null);
  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [dimensions, setDimensions] = useState<{ width: number; height: number } | null>(null);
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

  const scaleFor = (nextZoom: number) =>
    dimensions ? Math.max(VIEW_SIZE / dimensions.width, VIEW_SIZE / dimensions.height) * nextZoom : 1;
  const scale = scaleFor(zoom);
  const imageWidth = (dimensions?.width ?? VIEW_SIZE) * scale;
  const imageHeight = (dimensions?.height ?? VIEW_SIZE) * scale;

  const clamp = (next: { x: number; y: number }, nextScale = scale) => {
    const maxX = Math.max(0, ((dimensions?.width ?? VIEW_SIZE) * nextScale - VIEW_SIZE) / 2);
    const maxY = Math.max(0, ((dimensions?.height ?? VIEW_SIZE) * nextScale - VIEW_SIZE) / 2);
    return { x: Math.max(-maxX, Math.min(maxX, next.x)), y: Math.max(-maxY, Math.min(maxY, next.y)) };
  };

  function chooseFile(file?: File) {
    if (!file) return;
    if (file.size > MAX_UPLOAD_BYTES) {
      onError("That image is larger than 5 MB.");
      return;
    }
    setError("");
    setSource(file);
    setDimensions(null);
    setOffset({ x: 0, y: 0 });
    setZoom(1);
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!dragStart.current) return;
    setOffset(
      clamp({
        x: dragStart.current.x + event.clientX - dragStart.current.pointerX,
        y: dragStart.current.y + event.clientY - dragStart.current.pointerY,
      }),
    );
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? 20 : 5;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [step, 0],
      ArrowRight: [-step, 0],
      ArrowUp: [0, step],
      ArrowDown: [0, -step],
    };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    setOffset((current) => clamp({ x: current.x + move[0], y: current.y + move[1] }));
  }

  async function upload() {
    const image = imageRef.current;
    if (!image || !dimensions || uploading) return;
    const canvas = document.createElement("canvas");
    canvas.width = OUTPUT_SIZE;
    canvas.height = OUTPUT_SIZE;
    const context = canvas.getContext("2d");
    if (!context) {
      setError("Your browser couldn't prepare this image.");
      return;
    }
    const sourceSize = VIEW_SIZE / scale;
    const sourceX = (dimensions.width - sourceSize) / 2 - offset.x / scale;
    const sourceY = (dimensions.height - sourceSize) / 2 - offset.y / scale;
    context.drawImage(image, sourceX, sourceY, sourceSize, sourceSize, 0, 0, OUTPUT_SIZE, OUTPUT_SIZE);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) {
      setError("Your browser couldn't prepare this image.");
      return;
    }
    setUploading(true);
    setProgress(0);
    setError("");
    try {
      await onUpload(new File([blob], "avatar.png", { type: "image/png" }), setProgress);
      setSource(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn't upload this image.");
    } finally {
      setUploading(false);
    }
  }

  return (
    <>
      <input
        ref={inputRef}
        className="hn-visually-hidden"
        type="file"
        tabIndex={-1}
        accept={AVATAR_TYPES}
        onChange={(event) => {
          chooseFile(event.currentTarget.files?.[0]);
          event.currentTarget.value = "";
        }}
      />
      <Button size="sm" leadingIcon={<ImageUp />} disabled={disabled} onClick={() => inputRef.current?.click()}>
        Change picture
      </Button>
      <Dialog
        open={Boolean(sourceUrl)}
        onOpenChange={(open) => !open && !uploading && setSource(null)}
        title="Crop your picture"
        description="Drag to reposition, or use the arrow keys. Your picture is shown as a circle."
        dismissible={!uploading}
        footer={
          <>
            <DialogClose asChild>
              <Button disabled={uploading}>Cancel</Button>
            </DialogClose>
            <Button variant="primary" loading={uploading} disabled={!dimensions} onClick={() => void upload()}>
              Save picture
            </Button>
          </>
        }
      >
        <div className="account-crop">
          <div
            className="account-crop-frame"
            style={{ width: VIEW_SIZE, height: VIEW_SIZE }}
            tabIndex={0}
            role="img"
            aria-label="Crop area. Use arrow keys to move the image."
            onKeyDown={onKeyDown}
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              dragStart.current = { pointerX: event.clientX, pointerY: event.clientY, x: offset.x, y: offset.y };
            }}
            onPointerMove={onPointerMove}
            onPointerUp={() => (dragStart.current = null)}
            onPointerCancel={() => (dragStart.current = null)}
          >
            {sourceUrl && (
              <img
                ref={imageRef}
                src={sourceUrl}
                alt=""
                draggable={false}
                style={{
                  width: imageWidth,
                  height: imageHeight,
                  transform: `translate(-50%, -50%) translate(${offset.x}px, ${offset.y}px)`,
                }}
                onLoad={(event) =>
                  setDimensions({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })
                }
              />
            )}
          </div>
          <div className="account-crop-zoom">
            <ZoomOut size={16} aria-hidden="true" />
            <Slider.Root
              className="account-slider"
              min={1}
              max={3}
              step={0.01}
              value={[zoom]}
              disabled={uploading}
              onValueChange={([next]) => {
                setZoom(next);
                setOffset((current) => clamp(current, scaleFor(next)));
              }}
            >
              <Slider.Track className="account-slider-track">
                <Slider.Range className="account-slider-range" />
              </Slider.Track>
              <Slider.Thumb className="account-slider-thumb" aria-label="Zoom" />
            </Slider.Root>
            <ZoomIn size={16} aria-hidden="true" />
          </div>
          {uploading && (
            <div className="hn-progress" role="progressbar" aria-label="Upload progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
              <span style={{ width: `${progress}%` }} />
            </div>
          )}
          {error && <Callout tone="danger">{error}</Callout>}
        </div>
      </Dialog>
    </>
  );
}
