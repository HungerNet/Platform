import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { cx } from "./cx";

/**
 * Motion helpers. The CSS lives in packages/styles/src/motion.css; this file only decides *when*
 * things move. Everything degrades to static content without JavaScript or with reduced motion.
 */

/** Elements revealed as they scroll into view (kept in step with motion.css). */
const REVEAL_SELECTOR = [
  "[data-reveal]",
  "[data-reveal-group] > *",
  ".hn-band-head",
  ".hn-features > *",
  ".hn-steps > li",
  ".hn-cta",
  ".hn-screenshot",
].join(",");

const MAX_STAGGER = 8;

function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * How content arrives (scroll reveals and hero entrances). See motion.css and docs/theming.md.
 *  - blur:   rises into focus from a soft blur (default)
 *  - rise:   fades up, crisp
 *  - scale:  zooms in from slightly smaller
 *  - clip:   wipes up from behind a mask
 *  - tilt:   flips up from a 3D tilt
 *  - slide:  slides in from the left
 *  - focus:  sharpens from a blur in place, no movement
 *  - spring: rises with an overshoot
 */
export type EntranceStyle = "blur" | "rise" | "scale" | "clip" | "tilt" | "slide" | "focus" | "spring";

/**
 * How cards respond to the pointer.
 *  - lift:      springs up with an accent edge and one light sweep (default)
 *  - spotlight: a soft light follows the cursor across the card
 *  - tilt:      the card tilts toward the cursor in 3D
 *  - glow:      the edge lights up in the accent colour; nothing moves
 *  - quiet:     the border and surface brighten slightly; nothing moves
 */
export type HoverStyle = "lift" | "spotlight" | "tilt" | "glow" | "quiet";

export interface MotionOptions {
  entrance?: EntranceStyle;
  hover?: HoverStyle;
}

/** Cards that follow the pointer for the spotlight and tilt hover styles. */
const POINTER_CARDS = ".hn-feature, .hn-project-card, .hn-glass[data-interactive]";

/**
 * Mounted once by UIProvider.
 *  - Sets <html data-entrance data-hover> from the options (CSS picks the matching animation).
 *  - Marks <html data-scrolled> once the page has scrolled (the header firms up).
 *  - Adds `.hn-motion` to <html> and reveals matching elements as they enter the viewport.
 *    Elements that arrive together are staggered top-to-bottom, left-to-right.
 *  - For the spotlight and tilt hovers, feeds the pointer position to the card under it.
 */
export function useMotion({ entrance = "blur", hover = "lift" }: MotionOptions = {}) {
  useIsomorphicLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.entrance = entrance;
    root.dataset.hover = hover;
  }, [entrance, hover]);

  useEffect(() => {
    if (hover !== "spotlight" && hover !== "tilt") return;
    if (prefersReducedMotion() || !window.matchMedia("(hover: hover)").matches) return;
    let card: HTMLElement | null = null;
    let frame = 0;
    let last: PointerEvent | null = null;
    const reset = (element: HTMLElement) => {
      element.style.removeProperty("--rx");
      element.style.removeProperty("--ry");
    };
    const apply = () => {
      frame = 0;
      if (!last) return;
      const next = (last.target as Element | null)?.closest?.(POINTER_CARDS) as HTMLElement | null;
      if (card && card !== next) reset(card);
      card = next;
      if (!card) return;
      const box = card.getBoundingClientRect();
      const x = last.clientX - box.left;
      const y = last.clientY - box.top;
      card.style.setProperty("--mx", `${x}px`);
      card.style.setProperty("--my", `${y}px`);
      if (hover === "tilt") {
        card.style.setProperty("--rx", `${((x / box.width - 0.5) * 8).toFixed(2)}deg`);
        card.style.setProperty("--ry", `${((0.5 - y / box.height) * 8).toFixed(2)}deg`);
      }
    };
    const onMove = (event: PointerEvent) => {
      last = event;
      if (!frame) frame = window.requestAnimationFrame(apply);
    };
    document.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      document.removeEventListener("pointermove", onMove);
      if (frame) window.cancelAnimationFrame(frame);
      if (card) reset(card);
    };
  }, [hover]);

  useEffect(() => {
    const root = document.documentElement;
    const onScroll = () => {
      // Not `toggleAttribute`: some crawlers run this without it, and an error here takes the whole page down.
      if (window.scrollY > 8) root.setAttribute("data-scrolled", "");
      else root.removeAttribute("data-scrolled");
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Layout effect: hide not-yet-revealed content before the first paint, so it never flashes.
  useIsomorphicLayoutEffect(() => {
    if (prefersReducedMotion() || !("IntersectionObserver" in window)) return;
    const root = document.documentElement;
    // The page came with its content (startApp): what can be seen already stays where it is.
    if (root.dataset.served) {
      document.querySelectorAll(REVEAL_SELECTOR).forEach((element) => {
        const box = element.getBoundingClientRect();
        if (box.top < window.innerHeight && box.bottom > 0) element.setAttribute("data-revealed", "served");
      });
    }
    root.classList.add("hn-motion");

    const observer = new IntersectionObserver(
      (entries) => {
        const arriving = entries
          .filter((entry) => entry.isIntersecting)
          .map((entry) => ({
            element: entry.target as HTMLElement,
            box: entry.boundingClientRect,
          }))
          .sort((a, b) => a.box.top - b.box.top || a.box.left - b.box.left);
        arriving.forEach(({ element }, index) => {
          element.style.setProperty("--reveal-i", String(Math.min(index, MAX_STAGGER)));
          element.setAttribute("data-revealed", "");
          observer.unobserve(element);
        });
      },
      { rootMargin: "0px 0px -6% 0px", threshold: 0.06 },
    );

    const watched = new WeakSet<Element>();
    const scan = () => {
      document.querySelectorAll(REVEAL_SELECTOR).forEach((element) => {
        if (watched.has(element) || element.hasAttribute("data-revealed")) return;
        watched.add(element);
        observer.observe(element);
      });
    };
    scan();

    let frame = 0;
    const mutations = new MutationObserver(() => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        scan();
      });
    });
    mutations.observe(document.body, { childList: true, subtree: true });

    return () => {
      observer.disconnect();
      mutations.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
      root.classList.remove("hn-motion");
    };
  }, []);
}

/* ── Count-up ─────────────────────────────────────────────────────────────────── */

const NUMBER = /^(\D*?)(\d[\d,]*(?:\.\d+)?)(.*)$/;

/**
 * Counts the first number in `value` up from zero when it scrolls into view, keeping the prefix,
 * suffix, decimals and thousands separators ("779.9K", "100%", "5+ yrs"). Values without a
 * number render as-is. Screen readers get the final value only.
 */
export function CountUp({ value, duration = 1600, className }: { value: string; duration?: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const parts = useMemo(() => NUMBER.exec(value), [value]);
  const [display, setDisplay] = useState(value);

  useEffect(() => {
    const element = ref.current;
    if (!parts || !element || prefersReducedMotion() || !("IntersectionObserver" in window)) {
      setDisplay(value);
      return;
    }
    const [, prefix, digits, suffix] = parts;
    const target = Number.parseFloat(digits.replace(/,/g, ""));
    const decimals = digits.split(".")[1]?.length ?? 0;
    const grouped = digits.includes(",");
    const format = (n: number) =>
      prefix +
      (grouped
        ? n.toLocaleString("en-US", {
            minimumFractionDigits: decimals,
            maximumFractionDigits: decimals,
          })
        : n.toFixed(decimals)) +
      suffix;

    setDisplay(format(0));
    let raf = 0;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        observer.disconnect();
        const start = performance.now();
        const tick = (now: number) => {
          const progress = Math.min(1, (now - start) / duration);
          const eased = progress === 1 ? 1 : 1 - 2 ** (-10 * progress); // ease-out-expo
          setDisplay(progress === 1 ? value : format(target * eased));
          if (progress < 1) raf = window.requestAnimationFrame(tick);
        };
        raf = window.requestAnimationFrame(tick);
      },
      { threshold: 0.4 },
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
      window.cancelAnimationFrame(raf);
    };
  }, [value, parts, duration]);

  return (
    <span ref={ref} className={cx("hn-countup", className)}>
      <span aria-hidden="true">{display}</span>
      <span className="hn-visually-hidden">{value}</span>
    </span>
  );
}

/* ── Ambient pieces ───────────────────────────────────────────────────────────── */

/** Three slow, blurred colour fields. Colours come from --aurora-a/b/c on any ancestor. */
export function Aurora({ className, grid = false }: { className?: string; grid?: boolean }) {
  return (
    <>
      <div className={cx("hn-aurora", className)} aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
      {grid && <div className="hn-gridlines" aria-hidden="true" />}
    </>
  );
}

/** Deterministic pseudo-random in [0, 1) so particles render the same on every load. */
function seeded(index: number, salt: number) {
  const x = Math.sin(index * 127.1 + salt * 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Rising particles (embers, sparkles, pixels). Style with --particle-color, --particle-radius
 * (0 for square pixels) and --particle-opacity on an ancestor.
 */
export function Particles({
  count = 18,
  rise = 420,
  minSize = 2,
  maxSize = 5,
  className,
}: {
  count?: number;
  /** How far a particle travels, in px. */
  rise?: number;
  minSize?: number;
  maxSize?: number;
  className?: string;
}) {
  const particles = useMemo(
    () =>
      Array.from({ length: count }, (_, index) => {
        const size = minSize + Math.round(seeded(index, 1) * (maxSize - minSize));
        return {
          "--x": `${(seeded(index, 2) * 100).toFixed(2)}%`,
          "--size": `${size}px`,
          "--delay": `${(-seeded(index, 3) * 12).toFixed(2)}s`,
          "--duration": `${(7 + seeded(index, 4) * 7).toFixed(2)}s`,
          "--drift": `${Math.round((seeded(index, 5) - 0.5) * 120)}px`,
          "--spin": `${Math.round((seeded(index, 6) - 0.5) * 360)}deg`,
          "--rise": `${Math.round(rise * (0.6 + seeded(index, 7) * 0.6))}px`,
        } as CSSProperties;
      }),
    [count, rise, minSize, maxSize],
  );
  return (
    <div className={cx("hn-particles", className)} aria-hidden="true">
      {particles.map((style, index) => (
        <span key={index} style={style} />
      ))}
    </div>
  );
}

/** An endlessly scrolling row; children are rendered twice so the loop is seamless. */
export function Marquee({ children, label, className }: { children: ReactNode; label: string; className?: string }) {
  return (
    <div className={cx("hn-marquee", className)} role="region" aria-label={label}>
      <div className="hn-marquee-track">
        <div className="hn-marquee-set">{children}</div>
        <div className="hn-marquee-set" aria-hidden="true">
          {children}
        </div>
      </div>
    </div>
  );
}
