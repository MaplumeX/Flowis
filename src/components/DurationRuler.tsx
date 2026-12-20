import { useCallback, useRef, useState } from "react";
import { LayoutGroup, motion } from "motion/react";
import { hapticTap, hapticTick } from "../lib/haptics";
import { INDICATOR_SPRING, SNAPPY_TAP } from "../lib/motion";
import {
  DEFAULT_QUICK_DURATIONS_MIN,
  MAX_DURATION_MIN,
  MIN_DURATION_MIN,
} from "../types/focus";

const TICK_GAP_PX = 14;

interface DurationRulerProps {
  value: number;
  quickAnchors?: readonly number[];
  onChange: (nextMinutes: number) => void;
  disabled?: boolean;
}

function clampMinutes(n: number): number {
  return Math.max(MIN_DURATION_MIN, Math.min(MAX_DURATION_MIN, Math.round(n)));
}

// Explicit horizontal pointer capture with `touch-action: pan-y` prevents Android WebView
// edge-back gestures and vertical scroll from hijacking precision ruler scrubbing.
// See ADR 2026-12-18-flowis-core-and-overtime-engine.
export function DurationRuler({
  value,
  quickAnchors = DEFAULT_QUICK_DURATIONS_MIN,
  onChange,
  disabled = false,
}: DurationRulerProps) {
  const [dragging, setDragging] = useState(false);
  const [dragOffsetPx, setDragOffsetPx] = useState(0);

  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startMinutes: number;
    lastMinutes: number;
  } | null>(null);

  const commitMinutes = useCallback(
    (next: number, withHaptic: "tick" | "tap" | "none" = "none") => {
      const clamped = clampMinutes(next);
      if (clamped !== value) {
        if (withHaptic === "tick") hapticTick();
        if (withHaptic === "tap") hapticTap();
        onChange(clamped);
      }
    },
    [onChange, value]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startMinutes: value,
      lastMinutes: value,
    };
    setDragging(true);
    setDragOffsetPx(0);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragStateRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    const dx = e.clientX - st.startX;
    const rawMinutes = st.startMinutes - dx / TICK_GAP_PX;
    const snapped = clampMinutes(rawMinutes);
    const residualPx = (snapped - rawMinutes) * TICK_GAP_PX;
    setDragOffsetPx(residualPx);
    if (snapped !== st.lastMinutes) {
      st.lastMinutes = snapped;
      hapticTick();
      onChange(snapped);
    }
  };

  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragStateRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dragStateRef.current = null;
    setDragging(false);
    setDragOffsetPx(0);
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (disabled) return;
    const dominantDelta =
      Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (dominantDelta === 0) return;
    const step = dominantDelta > 0 ? 1 : -1;
    commitMinutes(value + step, "tick");
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const step = e.shiftKey ? 5 : 1;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") {
      e.preventDefault();
      commitMinutes(value + step, "tick");
    } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
      e.preventDefault();
      commitMinutes(value - step, "tick");
    } else if (e.key === "PageUp") {
      e.preventDefault();
      commitMinutes(value + 5, "tick");
    } else if (e.key === "PageDown") {
      e.preventDefault();
      commitMinutes(value - 5, "tick");
    } else if (e.key === "Home") {
      e.preventDefault();
      commitMinutes(MIN_DURATION_MIN, "tap");
    } else if (e.key === "End") {
      e.preventDefault();
      commitMinutes(MAX_DURATION_MIN, "tap");
    }
  };

  const windowHalf = 18;
  const startTick = Math.max(MIN_DURATION_MIN, value - windowHalf);
  const endTick = Math.min(MAX_DURATION_MIN, value + windowHalf);
  const ticks: number[] = [];
  for (let m = startTick; m <= endTick; m++) {
    ticks.push(m);
  }

  return (
    <div className="w-full select-none">
      {/* Horizontal precision dial track */}
      <div
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label="选择专注时长（分钟）"
        aria-valuemin={MIN_DURATION_MIN}
        aria-valuemax={MAX_DURATION_MIN}
        aria-valuenow={value}
        aria-valuetext={`${value} 分钟`}
        aria-disabled={disabled}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onWheel={handleWheel}
        onKeyDown={handleKeyDown}
        className={`relative h-[74px] w-full overflow-hidden rounded-md ${
          disabled
            ? "pointer-events-none opacity-40"
            : dragging
              ? "cursor-grabbing"
              : "cursor-grab"
        }`}
        style={{ touchAction: "pan-y" }}
      >
        {/* Center indicator needle */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-2 left-1/2 z-10 h-9 w-[2.5px] -translate-x-1/2 rounded-full bg-accent"
        />

        {/* Ticks positioned strictly with GPU translateX */}
        <div className="relative h-full w-full">
          {ticks.map((minute) => {
            const offsetPx = (minute - value) * TICK_GAP_PX + dragOffsetPx;
            const isMajor = minute % 5 === 0 || minute === 1;
            const isMedium = minute % 5 === 0;
            const isSelected = minute === value;
            const distance = Math.abs(minute - value);
            const opacity = Math.max(0.16, 1 - distance * 0.055);

            return (
              <div
                key={minute}
                aria-hidden="true"
                className="pointer-events-none absolute top-0 left-1/2 flex flex-col items-center"
                style={{
                  transform: `translateX(${offsetPx}px) translateX(-50%)`,
                  transition: dragging
                    ? "none"
                    : "transform 160ms var(--ease-emphasized)",
                  opacity,
                }}
              >
                <div
                  className={`mt-3 rounded-full ${
                    isSelected
                      ? "h-7 w-[2px] bg-accent"
                      : isMedium
                        ? "h-5 w-[1.5px] bg-text-secondary"
                        : "h-3 w-[1px] bg-border-strong"
                  }`}
                />
                {isMajor && (
                  <span
                    className={`tabular-digits mt-2 text-xs ${
                      isSelected
                        ? "font-semibold text-text"
                        : "font-medium text-text-muted"
                    }`}
                  >
                    {minute}
                  </span>
                )}
              </div>
            );
          })}
        </div>

        {/* Soft edge fades matching --surface */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-10"
          style={{
            background:
              "linear-gradient(to right, var(--surface), transparent)",
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 w-10"
          style={{
            background:
              "linear-gradient(to left, var(--surface), transparent)",
          }}
        />
      </div>

      {/* Quick anchor buttons (min 44px touch targets, >= 8px gap, balanced 3x2 grid for 6 items) */}
      <LayoutGroup id="duration-ruler-anchors">
        <div
          className={
            quickAnchors.length === 6
              ? "mx-auto mt-3 grid max-w-[260px] grid-cols-3 gap-2"
              : "mt-3 flex flex-wrap items-center justify-center gap-2"
          }
          role="group"
          aria-label="常用时长快捷选择"
        >
          {quickAnchors.map((anchor) => {
            const active = value === anchor;
            return (
              <motion.button
                key={anchor}
                type="button"
                disabled={disabled}
                whileTap={SNAPPY_TAP}
                onClick={() => commitMinutes(anchor, "tap")}
                className={`tabular-digits relative inline-flex min-h-[44px] min-w-[56px] items-center justify-center rounded-full px-3.5 text-sm transition-colors duration-150 md:min-h-[32px] md:min-w-[48px] md:rounded-[8px] md:px-2.5 md:text-xs ${
                  active
                    ? "font-semibold text-text"
                    : "bg-transparent font-medium text-text-muted hover:text-text-secondary"
                }`}
                aria-pressed={active}
              >
                {active && (
                  <motion.span
                    layout="position"
                    layoutId="ruler-anchor-active"
                    transition={INDICATOR_SPRING}
                    aria-hidden="true"
                    className="absolute inset-0 rounded-full bg-accent-subtle md:rounded-[8px]"
                  />
                )}
                <span className="relative z-10">{anchor}m</span>
              </motion.button>
            );
          })}
        </div>
      </LayoutGroup>
    </div>
  );
}
