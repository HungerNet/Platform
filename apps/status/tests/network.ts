import type { TcpSocket } from "../monitor/minecraft";

/** What a Minecraft server sends back: a packet with the status as text. */
export function statusReply(status: unknown): Uint8Array {
  const varint = (value: number) => {
    const bytes = [];
    for (; value > 0x7f; value >>>= 7) bytes.push((value & 0x7f) | 0x80);
    return [...bytes, value];
  };
  const text = [...new TextEncoder().encode(typeof status === "string" ? status : JSON.stringify(status))];
  const body = [0, ...varint(text.length), ...text];
  return Uint8Array.from([...varint(body.length), ...body]);
}

/** A connection that sends `chunks`, then hangs up unless `silent`. Remembers what it was sent. */
export function fakeSocket(chunks: Uint8Array[], { silent = false } = {}) {
  const sent: number[] = [];
  const state = { closed: false, sent };
  const socket: TcpSocket = {
    readable: new ReadableStream({
      start(controller) {
        chunks.forEach((chunk) => controller.enqueue(chunk));
        if (!silent) controller.close();
      },
    }),
    writable: new WritableStream({ write: (chunk) => void sent.push(...chunk) }),
    close: async () => void (state.closed = true),
  };
  return { socket, state };
}

export const noConnection = () => {
  throw new Error("No connection planned");
};
