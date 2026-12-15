import type { ReactNode } from "react";

/**
 * Desk buddy bodies. All original line drawings on a shared 32×40 rig, facing right, feet on y=40.
 * Every body uses the same part classes so gags and the walk cycle work on any of them:
 *   bd-rig (whole figure) > bd-leg-l / bd-leg-r, bd-body > bd-arm-l, bd-head, bd-arm-r (+ held prop at the hand).
 * Pivot points are set inline (transform-origin, in SVG user units).
 */

export type CharacterId = "stick" | "robot" | "cat" | "ghost" | "blob" | "mug";

type BodyProps = { held?: ReactNode };

const o = (x: number, y: number) => ({ transformOrigin: `${x}px ${y}px` });
const BG = "var(--background)";
const ACCENT = "var(--primary)";
const line = {
  stroke: "currentColor",
  strokeWidth: 1.6,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  fill: "none",
};
const shape = { ...line, fill: BG };

function Stick({ held }: BodyProps) {
  return (
    <g className="bd-rig">
      <g className="bd-leg-l" style={o(16, 30)}>
        <path d="M16 30 L14 40 h-1.6" {...line} />
      </g>
      <g className="bd-leg-r" style={o(16, 30)}>
        <path d="M16 30 L18 40 h1.6" {...line} />
      </g>
      <g className="bd-body">
        <g className="bd-arm-l" style={o(16, 19)}>
          <path d="M16 19 L14 27.5" {...line} />
        </g>
        <path d="M16 16 V30" {...line} />
        <g className="bd-head" style={o(16, 15.5)}>
          <circle cx="16" cy="10" r="5.5" {...shape} />
          <circle cx="18.6" cy="9.4" r="0.85" fill="currentColor" />
          <path d="M17.6 12.4 q1.2 0.7 2.2 -0.2" {...line} strokeWidth={1} />
        </g>
        <g className="bd-arm-r" style={o(16, 19)}>
          <path d="M16 19 L18 27.5" {...line} />
          <g transform="translate(18 27.5)">{held}</g>
        </g>
      </g>
    </g>
  );
}

function Robot({ held }: BodyProps) {
  return (
    <g className="bd-rig">
      <g className="bd-leg-l" style={o(14, 29)}>
        <path d="M14 29 V39.2 h-2" {...line} strokeWidth={2} />
      </g>
      <g className="bd-leg-r" style={o(18.5, 29)}>
        <path d="M18.5 29 V39.2 h2" {...line} strokeWidth={2} />
      </g>
      <g className="bd-body">
        <g className="bd-arm-l" style={o(11.5, 18.5)}>
          <path d="M11.5 18.5 L10.5 26.5" {...line} />
        </g>
        <rect x="10.5" y="16" width="11.5" height="13.5" rx="2" {...shape} />
        <circle cx="16.2" cy="22" r="1.3" fill={ACCENT} />
        <g className="bd-head" style={o(16.2, 15)}>
          <path d="M16.2 4 V1.4" {...line} strokeWidth={1.2} />
          <circle className="bd-blink" cx="16.2" cy="0.9" r="1.3" fill={ACCENT} />
          <rect x="10" y="4" width="12.5" height="10" rx="2.4" {...shape} />
          <rect x="16.6" y="7.4" width="3.6" height="2.2" rx="1.1" fill="currentColor" />
          <path d="M16.8 11.6 h3" {...line} strokeWidth={1} />
        </g>
        <g className="bd-arm-r" style={o(21, 18.5)}>
          <path d="M21 18.5 L22.2 26.5" {...line} />
          <g transform="translate(22.2 26.5)">{held}</g>
        </g>
      </g>
    </g>
  );
}

function Cat({ held }: BodyProps) {
  return (
    <g className="bd-rig">
      <g className="bd-leg-l" style={o(14, 29)}>
        <path d="M14 29 L13.6 39.6 h-1.4" {...line} />
      </g>
      <g className="bd-leg-r" style={o(18, 29)}>
        <path d="M18 29 L18.4 39.6 h1.6" {...line} />
      </g>
      <g className="bd-body">
        <g className="bd-tail" style={o(11.5, 28)}>
          <path d="M11.5 28 C5.5 28, 4 21, 7.2 17.6" {...line} />
        </g>
        <g className="bd-arm-l" style={o(13.4, 19.5)}>
          <path d="M13.4 19.5 L12.4 25.5" {...line} />
        </g>
        <ellipse cx="16" cy="23.5" rx="5" ry="6.8" {...shape} />
        <g className="bd-head" style={o(16, 16)}>
          <path d="M11.4 8.6 L11.6 2.6 L15 6 M17.6 6 L21 2.6 L21.2 8.6" {...line} fill={BG} />
          <circle cx="16.3" cy="10.6" r="5.6" {...shape} />
          <circle cx="18.2" cy="9.6" r="0.85" fill="currentColor" />
          <circle cx="21.1" cy="11.6" r="0.6" fill={ACCENT} />
          <path d="M19.6 12.6 l3.6 -0.4 M19.6 13.4 l3.4 0.8" {...line} strokeWidth={0.6} />
        </g>
        <g className="bd-arm-r" style={o(18.8, 19.5)}>
          <path d="M18.8 19.5 L20.4 25.5" {...line} />
          <g transform="translate(20.4 25.5)">{held}</g>
        </g>
      </g>
    </g>
  );
}

function Ghost({ held }: BodyProps) {
  return (
    <g className="bd-rig">
      {/* No legs: the walk cycle floats and sways the body instead. */}
      <g className="bd-body">
        <g className="bd-arm-l" style={o(9, 20)}>
          <path d="M9 20 q-3 2.5 -2.2 6" {...line} />
        </g>
        <path d="M8.5 35 V14 a7.5 7.5 0 0 1 15 0 V35 l-2.5 -2.4 l-2.5 2.4 l-2.5 -2.4 l-2.5 2.4 l-2.5 -2.4 z" {...shape} />
        <g className="bd-head" style={o(16, 16)}>
          <ellipse cx="17.4" cy="14" rx="1" ry="1.5" fill="currentColor" />
          <ellipse cx="21" cy="14" rx="1" ry="1.5" fill="currentColor" />
          <ellipse cx="19.3" cy="18.2" rx="0.9" ry="1.1" {...line} strokeWidth={1} />
        </g>
        <g className="bd-arm-r" style={o(23, 20)}>
          <path d="M23 20 q3 2.5 2.2 6" {...line} />
          <g transform="translate(25.2 26)">{held}</g>
        </g>
      </g>
    </g>
  );
}

function Blob({ held }: BodyProps) {
  return (
    <g className="bd-rig">
      <g className="bd-leg-l" style={o(12.5, 36)}>
        <ellipse cx="12" cy="38.8" rx="2.4" ry="1.3" {...shape} />
      </g>
      <g className="bd-leg-r" style={o(19.5, 36)}>
        <ellipse cx="20" cy="38.8" rx="2.4" ry="1.3" {...shape} />
      </g>
      <g className="bd-body" style={o(16, 38)}>
        <g className="bd-arm-l" style={o(7.8, 28)}>
          <path d="M7.8 28 l-2.6 3" {...line} />
        </g>
        <path d="M6 38 C6 26, 10 15.5, 16 15.5 C22 15.5, 26 26, 26 38 Z" {...line} fill={BG} />
        <path d="M6 38 C6 26, 10 15.5, 16 15.5 C22 15.5, 26 26, 26 38 Z" fill={ACCENT} opacity={0.18} />
        <g className="bd-head" style={o(16, 28)}>
          <circle cx="17.6" cy="25" r="1.1" fill="currentColor" />
          <circle cx="21.6" cy="25" r="1.1" fill="currentColor" />
          <path d="M18.4 28.6 q1.4 1 2.8 0" {...line} strokeWidth={1} />
          <path d="M12 20 q1.2 -1.6 2.8 -2" {...line} strokeWidth={1} opacity={0.5} />
        </g>
        <g className="bd-arm-r" style={o(24.2, 28)}>
          <path d="M24.2 28 l2.6 3" {...line} />
          <g transform="translate(26.8 31)">{held}</g>
        </g>
      </g>
    </g>
  );
}

function Mug({ held }: BodyProps) {
  return (
    <g className="bd-rig">
      <g className="bd-leg-l" style={o(13.5, 29)}>
        <path d="M13.5 29 L12.6 39.6 h-1.6" {...line} />
      </g>
      <g className="bd-leg-r" style={o(19, 29)}>
        <path d="M19 29 L19.8 39.6 h1.6" {...line} />
      </g>
      <g className="bd-body">
        <g className="bd-arm-l" style={o(10, 22)}>
          <path d="M10 22 L8.4 28" {...line} />
        </g>
        <path d="M10 15.5 h-2 a3.4 3.4 0 0 0 0 6.8 h2" {...line} />
        <path d="M9.5 13 h13.5 l-1 16.5 h-11.5 z" {...shape} />
        <path d="M10.2 15.2 h12.2" stroke={ACCENT} strokeWidth={2.2} />
        <g className="bd-head" style={o(16, 22)}>
          <circle cx="17.4" cy="19.4" r="0.85" fill="currentColor" />
          <circle cx="20.4" cy="19.4" r="0.85" fill="currentColor" />
          <path d="M17.6 22.4 q1.4 1.1 2.8 0" {...line} strokeWidth={1} />
        </g>
        <g className="bd-arm-r" style={o(22.4, 20)}>
          <path d="M22.4 20 L24.6 26" {...line} />
          <g transform="translate(24.6 26)">{held}</g>
        </g>
      </g>
    </g>
  );
}

export const CHARACTERS: {
  id: CharacterId;
  label: string;
  Body: (p: BodyProps) => ReactNode;
}[] = [
  { id: "stick", label: "Stick person", Body: Stick },
  { id: "robot", label: "Tiny robot", Body: Robot },
  { id: "cat", label: "Cat", Body: Cat },
  { id: "ghost", label: "Little ghost", Body: Ghost },
  { id: "blob", label: "Blob", Body: Blob },
  { id: "mug", label: "Coffee mug", Body: Mug },
];

export const DEFAULT_CHARACTER: CharacterId = "stick";

export function isCharacterId(v: unknown): v is CharacterId {
  return CHARACTERS.some((c) => c.id === v);
}
