// Makes its child draggable by finger (or mouse). Sideways past the threshold: the card flies out and
// onSwipe("left" | "right") runs. Up/down past the threshold: onSwipe("up" | "down") and the card springs back.
import type { ComponentChildren } from "preact";
import { useRef, useState } from "preact/hooks";

export type Dir = "left" | "right" | "up" | "down";

const THRESHOLD = 70; // px
const FLY_MS = 160;

function direction(dx: number, dy: number, min: number): Dir | null {
  if (Math.max(Math.abs(dx), Math.abs(dy)) < min) return null;
  return Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? "left" : "right") : dy < 0 ? "up" : "down";
}

type Props = { children: ComponentChildren; labels: Record<Dir, string>; onSwipe: (d: Dir) => void };

export function Swipeable({ children, labels, onSwipe }: Props) {
  const start = useRef<{ x: number; y: number } | null>(null);
  const last = useRef({ dx: 0, dy: 0 }); // latest position, even before the screen redraws (fast flicks)
  const [drag, setDrag] = useState({ dx: 0, dy: 0 });
  const [leaving, setLeaving] = useState<Dir | null>(null);

  function down(e: PointerEvent) {
    if (e.button !== 0 || leaving) return;
    start.current = { x: e.clientX, y: e.clientY };
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      // not available for synthetic events; dragging still works
    }
  }

  function move(e: PointerEvent) {
    if (!start.current) return;
    last.current = { dx: e.clientX - start.current.x, dy: e.clientY - start.current.y };
    setDrag(last.current);
  }

  // The phone took over the gesture (e.g. a system swipe): spring back, decide nothing.
  function cancel() {
    start.current = null;
    last.current = { dx: 0, dy: 0 };
    setDrag({ dx: 0, dy: 0 });
  }

  function up() {
    if (!start.current) return;
    start.current = null;
    const d = direction(last.current.dx, last.current.dy, THRESHOLD);
    last.current = { dx: 0, dy: 0 };
    if (d === "left" || d === "right") {
      setLeaving(d);
      setTimeout(() => {
        onSwipe(d);
        setLeaving(null);
        setDrag({ dx: 0, dy: 0 });
      }, FLY_MS);
      return;
    }
    if (d) onSwipe(d);
    setDrag({ dx: 0, dy: 0 });
  }

  const dragging = start.current !== null;
  const clampY = Math.max(-110, Math.min(110, drag.dy));
  const transform = leaving
    ? `translateX(${leaving === "left" ? -120 : 120}vw) rotate(${leaving === "left" ? -12 : 12}deg)`
    : `translate(${drag.dx}px, ${clampY}px) rotate(${drag.dx / 25}deg)`;
  const hint = direction(drag.dx, drag.dy, 12);
  const strength = Math.min(1, Math.max(Math.abs(drag.dx), Math.abs(drag.dy)) / THRESHOLD);

  return (
    <div class="swipe-area">
      <div
        class="swipeable"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={cancel}
        style={{ transform, transition: dragging ? "none" : `transform ${leaving ? FLY_MS : 200}ms ease-out` }}
      >
        {children}
      </div>
      {/* The label stays in place (outside the moving card) so it is never pushed off screen. */}
      {hint && !leaving && (
        <div class={`swipe-label ${hint}${strength >= 1 ? " ready" : ""}`} style={{ opacity: 0.35 + 0.65 * strength }} id="swipe-label">
          {labels[hint]}
        </div>
      )}
    </div>
  );
}
