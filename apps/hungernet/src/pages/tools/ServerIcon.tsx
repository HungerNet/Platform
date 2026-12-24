import { Button, Card, EmptyState, SegmentedControl, ToggleRow, useToast } from "@hungernet/ui";
import { Download, ImageUp } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ServerListEntry, ToolPage } from "./parts";

const SIZE = 64;
type Fit = "cover" | "contain";

/** Where the picture goes on the 64×64 canvas. */
export function placement(width: number, height: number, fit: Fit) {
  const scale = fit === "cover" ? Math.max(SIZE / width, SIZE / height) : Math.min(SIZE / width, SIZE / height);
  const w = width * scale;
  const h = height * scale;
  return { x: (SIZE - w) / 2, y: (SIZE - h) / 2, width: w, height: h };
}

export function ServerIcon() {
  const toast = useToast();
  const [image, setImage] = useState<ImageBitmap | null>(null);
  const [fit, setFit] = useState<Fit>("cover");
  const [pixels, setPixels] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const open = async (file: File | undefined) => {
    if (!file) return;
    try {
      const next = await createImageBitmap(file);
      setImage(next);
      // Pixel art stays sharp; everything else gets smoothed.
      setPixels(Math.max(next.width, next.height) <= SIZE);
    } catch {
      toast.error("Couldn't open that picture", "Use a PNG, JPEG, WebP or GIF.");
    }
  };

  useEffect(() => {
    if (!image) return;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = SIZE;
    const context = canvas.getContext("2d");
    if (!context) return;
    let source: CanvasImageSource = image;
    let { width, height } = image;
    const target = placement(width, height, fit);
    if (!pixels) {
      // Halving step by step keeps detail that one big jump would skip.
      while (width > target.width * 2 && height > target.height * 2) {
        const step = document.createElement("canvas");
        step.width = width = Math.max(1, Math.floor(width / 2));
        step.height = height = Math.max(1, Math.floor(height / 2));
        step.getContext("2d")?.drawImage(source, 0, 0, width, height);
        source = step;
      }
    }
    context.imageSmoothingEnabled = !pixels;
    context.imageSmoothingQuality = "high";
    context.drawImage(source, target.x, target.y, target.width, target.height);
    setResult(canvas.toDataURL("image/png"));
  }, [image, fit, pixels]);

  const save = () => {
    if (!result) return;
    const link = document.createElement("a");
    link.href = result;
    link.download = "server-icon.png";
    link.click();
  };

  return (
    <ToolPage path="/tools/server-icon" title="Server icon" description="Turn any picture into the 64×64 PNG Minecraft wants. It stays in your browser.">
      <Card
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          void open(event.dataTransfer.files[0]);
        }}
        data-dragging={dragging || undefined}
        className="hub-icon-drop"
      >
        <input
          ref={input}
          type="file"
          hidden
          accept="image/png,image/jpeg,image/webp,image/gif"
          aria-label="Choose a picture"
          onChange={(event) => {
            void open(event.target.files?.[0]);
            event.target.value = "";
          }}
        />
        {!result ? (
          <EmptyState
            icon={<ImageUp />}
            title="Drop a picture here"
            description="Square ones work best. PNG, JPEG, WebP or GIF."
            actions={
              <Button variant="primary" onClick={() => input.current?.click()}>
                Choose a picture
              </Button>
            }
          />
        ) : (
          <div className="hn-stack">
            <ServerListEntry name="Minecraft Server" lines={["&7A Minecraft Server"]} players={{ online: 12, max: 100 }} icon={result} />
            <div className="hn-cluster">
              <SegmentedControl<Fit>
                aria-label="Fit"
                value={fit}
                onValueChange={setFit}
                options={[
                  { value: "cover", label: "Fill the square" },
                  { value: "contain", label: "Show all of it" },
                ]}
              />
            </div>
            <ToggleRow label="Keep pixels sharp" description="For pixel art. Photos and logos look better without." checked={pixels} onCheckedChange={setPixels} />
            <div className="hn-cluster">
              <Button variant="primary" leadingIcon={<Download />} onClick={save}>
                Download server-icon.png
              </Button>
              <Button variant="ghost" leadingIcon={<ImageUp />} onClick={() => input.current?.click()}>
                Another picture
              </Button>
            </div>
            <p className="hn-hint" style={{ margin: 0 }}>
              Put the file in the server&apos;s folder, next to server.properties, under exactly this name. Then restart the server.
            </p>
          </div>
        )}
      </Card>
    </ToolPage>
  );
}
