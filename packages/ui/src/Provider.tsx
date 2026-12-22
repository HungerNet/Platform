import { Toast as RadixToast, Tooltip as RadixTooltip } from "radix-ui";
import { CheckCircle2, Info, OctagonAlert, X } from "lucide-react";
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { cx } from "./cx";
import { useMotion, type MotionOptions } from "./Motion";
import { ConfirmDialog, type ConfirmOptions } from "./Overlay";

/* ── Toasts ───────────────────────────────────────────────────────────────────────── */

export type ToastTone = "neutral" | "success" | "danger";

export interface ToastOptions {
  title: ReactNode;
  description?: ReactNode;
  tone?: ToastTone;
  /** Milliseconds; defaults to 5s (8s for errors). */
  duration?: number;
}

interface ToastItem extends ToastOptions {
  id: number;
}

export type ToastFn = ((options: ToastOptions) => void) & {
  success: (title: ReactNode, description?: ReactNode) => void;
  error: (title: ReactNode, description?: ReactNode) => void;
};

/* ── Confirm ──────────────────────────────────────────────────────────────────────── */

export interface ConfirmRequest extends ConfirmOptions {
  /** Runs inside the dialog (spinner while pending; errors are shown in the dialog). */
  onConfirm?: () => unknown | Promise<unknown>;
}

/** Resolves true once confirmed (and `onConfirm`, if given, succeeded); false when cancelled. */
export type ConfirmFn = (request: ConfirmRequest) => Promise<boolean>;

interface UIContextValue {
  toast: ToastFn;
  confirm: ConfirmFn;
}

const UIContext = createContext<UIContextValue | null>(null);

const TOAST_ICONS: Record<ToastTone, ReactNode> = {
  neutral: <Info />,
  success: <CheckCircle2 />,
  danger: <OctagonAlert />,
};

/**
 * Mount once at the root of every app: provides tooltips, toasts (`useToast`),
 * promise-based confirmation dialogs (`useConfirm`) — the replacement for `window.confirm` —
 * and the shared motion (scroll reveals, header scroll state; see Motion.tsx). `motion` picks the
 * site's entrance and card-hover styles.
 */
export function UIProvider({ children, motion }: { children: ReactNode; motion?: MotionOptions }) {
  useMotion(motion);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(1);
  const [pending, setPending] = useState<{ request: ConfirmRequest; resolve: (value: boolean) => void } | null>(
    null,
  );
  const [confirmOpen, setConfirmOpen] = useState(false);
  const confirmedRef = useRef(false);

  const toast = useMemo(() => {
    const push = (options: ToastOptions) => {
      const id = nextId.current++;
      setToasts((current) => [...current.slice(-3), { ...options, id }]);
    };
    const fn = push as ToastFn;
    fn.success = (title, description) => push({ title, description, tone: "success" });
    fn.error = (title, description) => push({ title, description, tone: "danger" });
    return fn;
  }, []);

  const confirm = useCallback<ConfirmFn>(
    (request) =>
      new Promise<boolean>((resolve) => {
        confirmedRef.current = false;
        setPending({ request, resolve });
        setConfirmOpen(true);
      }),
    [],
  );

  const value = useMemo(() => ({ toast, confirm }), [toast, confirm]);

  return (
    <UIContext.Provider value={value}>
      <RadixTooltip.Provider delayDuration={300} skipDelayDuration={200}>
        <RadixToast.Provider swipeDirection="right" label="Notifications">
          {children}
          {toasts.map((item) => (
            <RadixToast.Root
              key={item.id}
              className={cx("hn-toast", item.tone && item.tone !== "neutral" && `hn-toast--${item.tone}`)}
              duration={item.duration ?? (item.tone === "danger" ? 8000 : 5000)}
              type={item.tone === "danger" ? "foreground" : "background"}
              onOpenChange={(open) => {
                if (!open) {
                  window.setTimeout(() => setToasts((current) => current.filter((t) => t.id !== item.id)), 250);
                }
              }}
            >
              <span className="hn-toast-icon">{TOAST_ICONS[item.tone ?? "neutral"]}</span>
              <div>
                <RadixToast.Title className="hn-toast-title">{item.title}</RadixToast.Title>
                {item.description && (
                  <RadixToast.Description className="hn-toast-description">{item.description}</RadixToast.Description>
                )}
              </div>
              <RadixToast.Close className="hn-btn hn-btn--ghost hn-btn--icon hn-btn--sm" aria-label="Dismiss">
                <X />
              </RadixToast.Close>
            </RadixToast.Root>
          ))}
          <RadixToast.Viewport className="hn-toast-viewport" />
        </RadixToast.Provider>
        {pending && (
          <ConfirmDialog
            {...pending.request}
            open={confirmOpen}
            onOpenChange={(open) => {
              setConfirmOpen(open);
              if (!open) {
                pending.resolve(confirmedRef.current);
                // Once it has faded out, unless another question took its place meanwhile.
                window.setTimeout(() => setPending((current) => (current === pending ? null : current)), 200);
              }
            }}
            onConfirm={async () => {
              await pending.request.onConfirm?.();
              confirmedRef.current = true;
            }}
          />
        )}
      </RadixTooltip.Provider>
    </UIContext.Provider>
  );
}

function useUI(): UIContextValue {
  const value = useContext(UIContext);
  if (!value) throw new Error("Wrap the app in <UIProvider>.");
  return value;
}

export function useToast(): ToastFn {
  return useUI().toast;
}

export function useConfirm(): ConfirmFn {
  return useUI().confirm;
}
