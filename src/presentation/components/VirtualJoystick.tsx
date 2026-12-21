import { useEffect, useRef, useState } from "react";

export interface JoystickVector {
  dx: number; // -1 .. 1
  dy: number; // -1 .. 1 (yukari pozitif, asagi negatif)
  magnitude: number; // 0 .. 1
}

interface VirtualJoystickProps {
  disabled?: boolean;
  onVectorChange: (vector: JoystickVector) => void;
}

const RADIUS = 54;
const KNOB_RADIUS = 20;

export function VirtualJoystick({ disabled = false, onVectorChange }: VirtualJoystickProps) {
  const padRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [knob, setKnob] = useState({ x: 0, y: 0 });

  function updateFromClientPoint(clientX: number, clientY: number) {
    const el = padRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;

    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);

    if (dist > RADIUS) {
      dx = (dx / dist) * RADIUS;
      dy = (dy / dist) * RADIUS;
    }

    setKnob({ x: dx, y: dy });
    const normX = dx / RADIUS;
    const normY = -dy / RADIUS;
    const magnitude = Math.min(1, dist / RADIUS);
    onVectorChange({ dx: normX, dy: normY, magnitude });
  }

  function resetKnob() {
    setDragging(false);
    setKnob({ x: 0, y: 0 });
    onVectorChange({ dx: 0, dy: 0, magnitude: 0 });
  }

  useEffect(() => {
    if (!dragging) return;

    function handleMove(e: PointerEvent) {
      updateFromClientPoint(e.clientX, e.clientY);
    }

    function handleUp() {
      resetKnob();
    }

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
    window.addEventListener("pointercancel", handleUp);

    return () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
      window.removeEventListener("pointercancel", handleUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dragging]);

  return (
    <div
      ref={padRef}
      onPointerDown={(e) => {
        if (disabled) return;
        e.preventDefault();
        setDragging(true);
        updateFromClientPoint(e.clientX, e.clientY);
      }}
      role="slider"
      aria-label="Sanal yürüyüş joystick"
      aria-disabled={disabled}
      style={{
        width: RADIUS * 2 + 16,
        height: RADIUS * 2 + 16,
        borderRadius: "50%",
        background: disabled ? "#ece6dd" : "#f5efe6",
        border: "2px solid var(--border-warm, #d6c7b2)",
        position: "relative",
        touchAction: "none",
        userSelect: "none",
        cursor: disabled ? "not-allowed" : "grab",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        opacity: disabled ? 0.55 : 1,
      }}
    >
      <div
        style={{
          width: KNOB_RADIUS * 2,
          height: KNOB_RADIUS * 2,
          borderRadius: "50%",
          background: "#3287E8",
          border: "3px solid #ffffff",
          boxShadow: "0 6px 14px rgba(0, 0, 0, 0.2)",
          transform: `translate(${knob.x}px, ${knob.y}px)`,
          transition: dragging ? "none" : "transform 120ms ease-out",
          pointerEvents: "none",
        }}
      />
    </div>
  );
}