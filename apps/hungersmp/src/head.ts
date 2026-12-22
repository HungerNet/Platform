/**
 * A player's face as a PNG, for link previews: the 8×8 pixels of their skin that the game draws
 * as the head, enlarged. Runs in the Worker (`/heads/<skin>.png`), which has no canvas.
 */

/** The width and height of the picture. */
export const HEAD_SIZE = 256;

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
/** Bytes per pixel by PNG color type, at 8 bits. */
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

type Color = [red: number, green: number, blue: number, alpha: number];
interface Picture {
  width: number;
  height: number;
  at(x: number, y: number): Color;
}

async function pump(bytes: Uint8Array<ArrayBuffer>, through: CompressionStream | DecompressionStream): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(through)).arrayBuffer());
}

/** Reads a PNG of the kinds skins come in. `null` for anything else. */
async function decode(png: Uint8Array): Promise<Picture | null> {
  if (!SIGNATURE.every((byte, index) => png[index] === byte)) return null;
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const data: Uint8Array<ArrayBuffer>[] = [];
  let width = 0;
  let height = 0;
  let depth = 0;
  let type = -1;
  let palette = new Uint8Array();
  let transparency = new Uint8Array();
  for (let at = 8; at + 12 <= png.length; ) {
    const length = view.getUint32(at);
    const name = String.fromCharCode(...png.subarray(at + 4, at + 8));
    const body = png.slice(at + 8, at + 8 + length);
    if (body.length !== length) return null;
    if (name === "IHDR") {
      width = view.getUint32(at + 8);
      height = view.getUint32(at + 12);
      depth = body[8] ?? 0;
      type = body[9] ?? -1;
      if (body[12] !== 0) return null; // interlaced
    } else if (name === "PLTE") palette = body;
    else if (name === "tRNS") transparency = body;
    else if (name === "IDAT") data.push(body);
    else if (name === "IEND") break;
    at += 12 + length;
  }
  const channels = CHANNELS[type];
  // Below 8 bits only palettes (and grey, which nobody uses) are possible.
  if (!channels || width !== 64 || (height !== 64 && height !== 32)) return null;
  if (depth !== 8 && !(type === 3 && (depth === 1 || depth === 2 || depth === 4))) return null;

  const raw = await pump(join(data), new DecompressionStream("deflate"));
  const stride = Math.ceil((width * channels * depth) / 8);
  if (raw.length < (stride + 1) * height) return null;
  const pixels = unfilter(raw, stride, height, Math.max(1, (channels * depth) / 8));
  const byte = (x: number, y: number, channel: number) => pixels[y * stride + x * channels + channel] ?? 0;
  return {
    width,
    height,
    at(x, y) {
      if (type === 3) {
        const packed = pixels[y * stride + Math.floor((x * depth) / 8)] ?? 0;
        const index = (packed >> (8 - depth - ((x * depth) % 8))) & (2 ** depth - 1);
        return [palette[index * 3] ?? 0, palette[index * 3 + 1] ?? 0, palette[index * 3 + 2] ?? 0, transparency[index] ?? 255];
      }
      const grey = channels < 3;
      const [red, green, blue] = grey ? [byte(x, y, 0), byte(x, y, 0), byte(x, y, 0)] : [byte(x, y, 0), byte(x, y, 1), byte(x, y, 2)];
      return [red, green, blue, channels % 2 === 0 ? byte(x, y, channels - 1) : 255];
    },
  };
}

function join(parts: Uint8Array<ArrayBuffer>[]): Uint8Array<ArrayBuffer> {
  const all = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

/** Undoes the per-row prediction PNG applies before compressing. */
function unfilter(raw: Uint8Array, stride: number, height: number, step: number): Uint8Array {
  const out = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const at = y * stride + x;
      const left = x >= step ? (out[at - step] ?? 0) : 0;
      const up = y > 0 ? (out[at - stride] ?? 0) : 0;
      const corner = x >= step && y > 0 ? (out[at - stride - step] ?? 0) : 0;
      let predicted = 0;
      if (filter === 1) predicted = left;
      else if (filter === 2) predicted = up;
      else if (filter === 3) predicted = (left + up) >> 1;
      else if (filter === 4) {
        const estimate = left + up - corner;
        const [a, b, c] = [Math.abs(estimate - left), Math.abs(estimate - up), Math.abs(estimate - corner)];
        predicted = a <= b && a <= c ? left : b <= c ? up : corner;
      }
      out[at] = (raw[y * (stride + 1) + 1 + x] ?? 0) + predicted;
    }
  }
  return out;
}

/** The face with the hat over it: 64 colors, row by row. The same rules as `PlayerHead`. */
function face(skin: Picture): Color[] {
  // Old, half-height skins often fill the unused hat area with black; the game skips it then.
  let hat = skin.height === 64;
  for (let y = 0; y < 32 && !hat; y++) for (let x = 32; x < 64 && !hat; x++) hat = skin.at(x, y)[3] < 128;
  return Array.from({ length: 64 }, (_, index) => {
    const [x, y] = [index % 8, index >> 3];
    const skinColor = skin.at(8 + x, 8 + y);
    const [red, green, blue, alpha] = hat ? skin.at(40 + x, 8 + y) : [0, 0, 0, 0];
    const mix = (over: number, under: number) => Math.round((over * alpha + under * (255 - alpha)) / 255);
    return [mix(red, skinColor[0]), mix(green, skinColor[1]), mix(blue, skinColor[2]), 255];
  });
}

let crcTable: Uint32Array | undefined;
function crc(bytes: Uint8Array): number {
  crcTable ??= Uint32Array.from({ length: 256 }, (_, index) => {
    let value = index;
    for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    return value;
  });
  let sum = 0xffffffff;
  for (const byte of bytes) sum = (crcTable[(sum ^ byte) & 255] ?? 0) ^ (sum >>> 8);
  return (sum ^ 0xffffffff) >>> 0;
}

function chunk(name: string, body: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(body.length + 12);
  const view = new DataView(out.buffer);
  view.setUint32(0, body.length);
  for (let index = 0; index < 4; index++) out[4 + index] = name.charCodeAt(index);
  out.set(body, 8);
  view.setUint32(8 + body.length, crc(out.subarray(4, 8 + body.length)));
  return out;
}

/** The picture of the head on this skin, or `null` if it isn't a skin. */
export async function headPng(skin: Uint8Array): Promise<Uint8Array<ArrayBuffer> | null> {
  const picture = await decode(skin).catch(() => null);
  if (!picture) return null;
  const colors = face(picture);
  const scale = HEAD_SIZE / 8;
  // One palette entry per pixel of the face, so each row is just numbers.
  const rows = new Uint8Array((HEAD_SIZE + 1) * HEAD_SIZE);
  for (let y = 0; y < HEAD_SIZE; y++) {
    for (let x = 0; x < HEAD_SIZE; x++) rows[y * (HEAD_SIZE + 1) + 1 + x] = Math.floor(y / scale) * 8 + Math.floor(x / scale);
  }
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, HEAD_SIZE);
  view.setUint32(4, HEAD_SIZE);
  header.set([8, 3], 8);
  return join([
    Uint8Array.from(SIGNATURE),
    chunk("IHDR", header),
    chunk("PLTE", Uint8Array.from(colors.flatMap((color) => color.slice(0, 3)))),
    chunk("IDAT", await pump(rows, new CompressionStream("deflate"))),
    chunk("IEND", new Uint8Array()),
  ]);
}
