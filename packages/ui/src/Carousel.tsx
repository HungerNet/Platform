import { Children, useEffect, useRef, useState, type ReactNode } from "react";
import { cx } from "./cx";

/** How fast it drifts, in px per ms. */
const DRIFT = -0.045;
const SLOW_DOWN_MS = 700;
const SPEED_UP_MS = 1100;
/** A flick is no faster than this. */
const MAX_FLICK = 2.5;
/** A press that moves further than this is a drag, not a click. */
const DRAG_PX = 6;
/** The style shows three at once: with fewer there's nothing to go round. */
const ENOUGH = 3;

const smooth = (t: number) => t * t * (3 - 2 * t);

/**
 * Cards drifting by in an endless row. The speed eases in and out, so it glides to a stop under the
 * pointer (or keyboard focus) and picks up again after. It can also be dragged, flicked and scrolled
 * sideways. Until JavaScript runs, with few cards and with `still`, it's a row that scrolls by hand;
 * with reduced motion, a grid. The styles are in motion.css.
 */
export function Carousel({ children, label, still = false, className }: { children: ReactNode; label: string; still?: boolean; className?: string }) {
  const root = useRef<HTMLDivElement>(null);
  const [copies, setCopies] = useState(0);
  const moving = copies > 0;
  const count = Children.count(children);

  useEffect(() => {
    const element = root.current;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (!element || still || count < ENOUGH) return setCopies(0);
    const measure = () => {
      const set = element.querySelector<HTMLElement>(".hn-carousel-set")?.offsetWidth;
      setCopies(reduced.matches ? 0 : set ? Math.ceil(element.offsetWidth / set) : 1);
    };
    measure();
    const sizes = new ResizeObserver(measure);
    sizes.observe(element);
    reduced.addEventListener?.("change", measure);
    return () => {
      sizes.disconnect();
      reduced.removeEventListener?.("change", measure);
    };
  }, [count, still]);

  useEffect(() => {
    const element = root.current;
    const track = element?.querySelector<HTMLElement>(".hn-carousel-track");
    const set = element?.querySelector<HTMLElement>(".hn-carousel-set");
    if (!moving || !element || !track || !set) return;

    let x = 0;
    let speed = 0;
    let change = { from: 0, to: DRIFT, ms: SPEED_UP_MS, at: 0 };
    let hovered = false;
    let focused: HTMLElement | null = null;
    let drag: { id: number; startX: number; lastX: number; lastAt: number; speed: number; active: boolean } | null = null;
    let dragged = false;
    let frame = 0;
    let last = 0;

    const settle = () => {
      const to = hovered || focused ? 0 : DRIFT;
      change = { from: speed, to, ms: to ? SPEED_UP_MS : SLOW_DOWN_MS, at: performance.now() };
    };
    const place = () => {
      const width = set.offsetWidth;
      if (width) x = x > 0 || x <= -width ? -(((-x % width) + width) % width) : x;
      track.style.transform = `translate3d(${x}px, 0, 0)`;
    };
    const tick = (now: number) => {
      const passed = Math.min(now - last, 50);
      last = now;
      if (!drag?.active) {
        speed = change.from + (change.to - change.from) * smooth(Math.min(1, Math.max(0, (now - change.at) / change.ms)));
        x += speed * passed;
        if (focused) {
          // Bring the card that has the focus into view.
          const left = focused.offsetLeft;
          const wanted = Math.min(-left + element.clientWidth - focused.offsetWidth, Math.max(-left, x));
          x += (Math.min(0, wanted) - x) * (1 - Math.exp(-passed / 120));
        }
      }
      place();
      frame = window.requestAnimationFrame(tick);
    };
    const run = (on: boolean) => {
      window.cancelAnimationFrame(frame);
      if (!on) return;
      last = performance.now();
      frame = window.requestAnimationFrame(tick);
    };

    const onEnter = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      hovered = true;
      settle();
    };
    const onLeave = () => {
      if (!hovered) return;
      hovered = false;
      settle();
    };
    const onFocus = (event: FocusEvent) => {
      const target = event.target as HTMLElement;
      if (!target.matches(":focus-visible")) return;
      focused = [...set.children].find((card) => card.contains(target)) as HTMLElement | undefined ?? null;
      settle();
    };
    const onBlur = () => {
      if (!focused) return;
      focused = null;
      settle();
    };
    const onDown = (event: PointerEvent) => {
      dragged = false;
      if (event.button !== 0) return;
      drag = { id: event.pointerId, startX: event.clientX, lastX: event.clientX, lastAt: event.timeStamp, speed: 0, active: false };
    };
    const onMove = (event: PointerEvent) => {
      if (drag?.id !== event.pointerId) return;
      if (!drag.active) {
        if (Math.abs(event.clientX - drag.startX) < DRAG_PX) return;
        drag.active = dragged = true;
        drag.lastX = event.clientX;
        element.setPointerCapture(event.pointerId);
        element.setAttribute("data-dragging", "");
      }
      const moved = event.clientX - drag.lastX;
      const passed = event.timeStamp - drag.lastAt;
      x += moved;
      if (passed > 0) drag.speed = drag.speed * 0.6 + (moved / passed) * 0.4;
      drag.lastX = event.clientX;
      drag.lastAt = event.timeStamp;
    };
    const onUp = (event: PointerEvent) => {
      if (drag?.id !== event.pointerId) return;
      const { active, lastAt, speed: flick } = drag;
      drag = null;
      if (!active) return;
      element.removeAttribute("data-dragging");
      // Held still before letting go: no flick.
      speed = event.timeStamp - lastAt > 80 ? 0 : Math.min(MAX_FLICK, Math.max(-MAX_FLICK, flick));
      settle();
    };
    const onClick = (event: MouseEvent) => {
      if (!dragged) return;
      dragged = false;
      event.preventDefault();
      event.stopPropagation();
    };
    const onWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
      event.preventDefault();
      x -= event.deltaX;
    };
    // Otherwise the browser drags the link itself.
    const onDragStart = (event: DragEvent) => event.preventDefault();

    const stop = new AbortController();
    const { signal } = stop;
    element.addEventListener("pointerenter", onEnter, { signal });
    element.addEventListener("pointerleave", onLeave, { signal });
    element.addEventListener("focusin", onFocus, { signal });
    element.addEventListener("focusout", onBlur, { signal });
    element.addEventListener("pointerdown", onDown, { signal });
    element.addEventListener("pointermove", onMove, { signal });
    element.addEventListener("pointerup", onUp, { signal });
    element.addEventListener("pointercancel", onUp, { signal });
    element.addEventListener("click", onClick, { signal, capture: true });
    element.addEventListener("wheel", onWheel, { signal, passive: false });
    element.addEventListener("dragstart", onDragStart, { signal });

    // Where it was scrolled to by hand before.
    x = -element.scrollLeft;
    element.scrollLeft = 0;
    hovered = element.matches(":hover") && window.matchMedia("(hover: hover)").matches;
    settle();
    // Nobody sees it off screen.
    const seen = "IntersectionObserver" in window ? new IntersectionObserver(([entry]) => run(entry.isIntersecting)) : null;
    if (seen) seen.observe(element);
    else run(true);
    return () => {
      stop.abort();
      seen?.disconnect();
      window.cancelAnimationFrame(frame);
      element.removeAttribute("data-dragging");
      track.style.transform = "";
    };
  }, [moving]);

  return (
    <div ref={root} className={cx("hn-carousel", className)} role="region" aria-label={label} data-moving={moving || undefined} data-reveal="">
      <div className="hn-carousel-track">
        <div className="hn-carousel-set">{children}</div>
        {Array.from({ length: copies }, (_, index) => (
          <Copy key={index}>{children}</Copy>
        ))}
      </div>
    </div>
  );
}

/** The same cards again, for the pointer only: the keyboard and screen readers have the first ones. */
function Copy({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelectorAll<HTMLElement>("a, button").forEach((element) => {
      element.tabIndex = -1;
    });
  });
  return (
    <div ref={ref} className="hn-carousel-set" aria-hidden="true">
      {children}
    </div>
  );
}
