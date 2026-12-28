import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Carousel } from "../src";

/** Runs the animation by hand, a frame of 16 ms at a time. */
let frames: FrameRequestCallback[] = [];
let now = 0;
const play = (ms: number) => {
  for (const end = now + ms; now < end; ) {
    now += 16;
    const due = frames;
    frames = [];
    due.forEach((callback) => callback(now));
  }
};

beforeEach(() => {
  frames = [];
  now = 0;
  vi.stubGlobal("IntersectionObserver", undefined);
  Reflect.deleteProperty(window, "IntersectionObserver");
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => frames.push(callback));
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => void (frames = []));
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(1000);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const cards = (count: number) => Array.from({ length: count }, (_, index) => <a key={index} href={`#${index}`}>{`Card ${index}`}</a>);
const at = () => Number(/translate3d\((-?[\d.e-]+)px/.exec(document.querySelector<HTMLElement>(".hn-carousel-track")!.style.transform)?.[1] ?? 0);
const distance = (ms: number) => {
  const before = at();
  play(ms);
  return before - at();
};

it("eases to a stop under the pointer, and on again after", () => {
  render(<Carousel label="Featured">{cards(3)}</Carousel>);
  const region = screen.getByRole("region", { name: "Featured" });
  play(2000);
  const full = distance(160);
  expect(full).toBeGreaterThan(5);
  fireEvent.pointerEnter(region, { pointerType: "mouse" });
  const slowing = [distance(240), distance(240), distance(240)];
  expect(slowing[0]).toBeGreaterThan(slowing[1]);
  expect(slowing[1]).toBeGreaterThan(slowing[2]);
  play(100);
  expect(distance(500)).toBe(0);
  fireEvent.pointerLeave(region);
  play(1500);
  expect(distance(160)).toBeCloseTo(full, 1);
});

it("has the copies for the pointer only, which can click them", () => {
  render(<Carousel label="Featured">{cards(3)}</Carousel>);
  expect(screen.getAllByRole("link")).toHaveLength(3);
  const copy = screen.getAllByText("Card 1")[1];
  expect(copy).toHaveAttribute("tabindex", "-1");
  expect(fireEvent.click(copy)).toBe(true);
});

it("doesn't follow a link at the end of a drag", () => {
  render(<Carousel label="Featured">{cards(3)}</Carousel>);
  const region = screen.getByRole("region");
  region.setPointerCapture = () => undefined;
  const card = screen.getByRole("link", { name: "Card 1" });
  fireEvent.pointerDown(card, { pointerId: 1, button: 0, clientX: 300 });
  fireEvent.pointerMove(card, { pointerId: 1, clientX: 290 });
  fireEvent.pointerMove(card, { pointerId: 1, clientX: 200 });
  fireEvent.pointerUp(card, { pointerId: 1, clientX: 200 });
  expect(fireEvent.click(card)).toBe(false);
  expect(fireEvent.click(card)).toBe(true);
});

it("stays still with few cards", () => {
  render(<Carousel label="Featured">{cards(2)}</Carousel>);
  expect(screen.getByRole("region")).not.toHaveAttribute("data-moving");
  expect(screen.getAllByText("Card 1")).toHaveLength(1);
});
