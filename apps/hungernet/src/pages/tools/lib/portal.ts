/** Where a Nether portal belongs so it links to the one on the other side. */

export interface Point {
  x: number;
  z: number;
}

export type Dimension = "overworld" | "nether";

/** The matching place in the other dimension: 8 blocks in the Overworld are 1 in the Nether. */
export function otherSide({ x, z }: Point, from: Dimension): Point {
  const scale = from === "overworld" ? 1 / 8 : 8;
  // `+ 0` turns -0 into 0.
  return { x: Math.floor(x * scale) + 0, z: Math.floor(z * scale) + 0 };
}

/** How far around that place the game looks for a portal before it makes a new one. */
export const SEARCH_RADIUS: Record<Dimension, number> = { overworld: 128, nether: 16 };
