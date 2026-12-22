import { useEffect, useRef, useState } from "react";
import { Avatar } from "./Feedback";
import { cx } from "./cx";

export interface PlayerHeadProps {
  name: string;
  /** The texture's id on textures.minecraft.net; the API only passes on valid ones. */
  skin: string | null | undefined;
  size?: number;
  className?: string;
}

/** A Minecraft player's face, cut out of their skin. Their initials without a skin. */
export function PlayerHead({ name, skin, size = 32, className }: PlayerHeadProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const shown = skin && skin !== failed && /^[0-9a-f]+$/i.test(skin) ? skin : null;

  useEffect(() => {
    if (!shown) return;
    const image = new Image();
    image.crossOrigin = "anonymous"; // the pixels can only be read with permission, which Mojang gives
    image.onload = () => {
      const context = canvas.current?.getContext("2d");
      if (context) drawHead(context, image);
    };
    image.onerror = () => setFailed(shown);
    image.src = `https://textures.minecraft.net/texture/${shown}`;
    return () => {
      image.onload = image.onerror = null;
    };
  }, [shown]);

  if (!shown) return <Avatar name={name.replace(/^[^A-Za-z0-9]+/, "")} size={size} square className={className} />;
  return <canvas ref={canvas} width={8} height={8} aria-hidden="true" className={cx("hn-player-head", className)} style={{ width: size, height: size, borderRadius: size / 8 }} />;
}

/** The face at (8, 8) with the hat layer at (40, 8) over it, both 8×8 pixels. */
function drawHead(context: CanvasRenderingContext2D, skin: HTMLImageElement) {
  context.clearRect(0, 0, 8, 8);
  context.drawImage(skin, 8, 8, 8, 8, 0, 0, 8, 8);
  if (!hasBlankHat(skin)) context.drawImage(skin, 40, 8, 8, 8, 0, 0, 8, 8);
}

/**
 * Skins from before 2014 are 64×32, and many fill the unused hat area with solid black.
 * The game ignores that area when nothing in it is see-through, and so does this.
 */
function hasBlankHat(skin: HTMLImageElement): boolean {
  if (skin.naturalHeight * 2 !== skin.naturalWidth) return false;
  const area = document.createElement("canvas");
  area.width = area.height = 32;
  const context = area.getContext("2d");
  if (!context) return false;
  context.drawImage(skin, 32, 0, 32, 32, 0, 0, 32, 32);
  const { data } = context.getImageData(0, 0, 32, 32);
  for (let alpha = 3; alpha < data.length; alpha += 4) if (data[alpha] < 128) return false;
  return true;
}
