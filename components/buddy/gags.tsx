import type { ReactNode } from "react";

/**
 * Short, quiet gags. Choreography lives in styles.ts (keyed by data-gag); this file holds timing and props.
 * `Held` is drawn at the front hand (origin = hand, counter-rotated so it stays upright);
 * `Overlay` is drawn in figure space (32×40, feet on y=40).
 */

export type GagId = "wave" | "coffee" | "trip" | "todo" | "nap" | "juggle" | "sticky" | "jump" | "peek" | "clipboard" | "puddle";

export type Gag = {
  id: GagId;
  ms: number;
  /** Pops up from the bottom edge instead of walking in. */
  noWalk?: boolean;
  Held?: () => ReactNode;
  Overlay?: () => ReactNode;
};

const ACCENT = "var(--primary)";
const BG = "var(--background)";
const thin = {
  stroke: "currentColor",
  strokeWidth: 1,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  fill: "none",
};

const Steam = () => (
  <g opacity={0.7}>
    {[2.4, 4.6].map((x, i) => (
      <path
        key={x}
        className="bd-steam"
        style={{ animationDelay: `${i * 0.55}s` }}
        d={`M${x} -6 q-1 -1.2 0 -2.4 q1 -1.2 0 -2.4`}
        {...thin}
        strokeWidth={0.8}
      />
    ))}
  </g>
);

export const GAGS: Record<GagId, Gag> = {
  wave: { id: "wave", ms: 2800 },
  coffee: {
    id: "coffee",
    ms: 4600,
    Held: () => (
      <g className="bd-held">
        <path d="M1 -3.6 h-1.3 a1.5 1.5 0 0 0 0 3 H1" {...thin} />
        <rect x="1" y="-5" width="5.4" height="6" rx="1" {...thin} fill={BG} />
        <path d="M1.6 -3.8 h4.2" stroke={ACCENT} strokeWidth={1} />
        <Steam />
      </g>
    ),
  },
  trip: {
    id: "trip",
    ms: 4400,
    Overlay: () => (
      <>
        <g className="bd-bug">
          <ellipse cx="27" cy="38.8" rx="1.6" ry="1.1" fill="currentColor" />
          <path d="M26 39.6 l-0.6 0.6 M27 39.8 v0.6 M28 39.6 l0.6 0.6 M28.4 38.2 l0.9 -0.8" {...thin} strokeWidth={0.5} />
        </g>
        <circle className="bd-dust" cx="22" cy="38.5" r="1.6" fill="currentColor" opacity={0.25} />
        <circle className="bd-dust" cx="42" cy="38" r="2" fill="currentColor" opacity={0.25} />
      </>
    ),
  },
  todo: {
    id: "todo",
    ms: 4800,
    Held: () => (
      <g className="bd-held">
        <g className="bd-sign">
          <path d="M0 0 V-7" {...thin} />
          <rect x="-11" y="-17.5" width="22" height="11" rx="1.2" {...thin} fill={BG} />
          <text
            x="0"
            y="-9.2"
            textAnchor="middle"
            fontSize="7.6"
            fontWeight="700"
            fill="currentColor"
            style={{ fontFamily: "inherit", letterSpacing: "0.3px" }}
          >
            TODO
          </text>
        </g>
        <g className="bd-crumple">
          <circle cx="0" cy="-5" r="2.4" {...thin} fill={BG} />
          <path d="M-1.2 -6 l1.4 1 l1 -1.4 M-1 -4 l1.6 0.2" {...thin} strokeWidth={0.6} />
        </g>
      </g>
    ),
    Overlay: () => (
      <g className="bd-ball">
        <circle cx="21" cy="9" r="2.2" {...thin} fill={BG} />
        <path d="M20 8 l1.3 1 l1 -1.3" {...thin} strokeWidth={0.6} />
      </g>
    ),
  },
  nap: {
    id: "nap",
    ms: 5600,
    Overlay: () => (
      <g className="bd-zs" fill="currentColor" style={{ fontWeight: 700 }}>
        {[5, 6.2, 7.4].map((size, i) => (
          <text key={size} className="bd-z" x={23 + i} y="15" fontSize={size} style={{ animationDelay: `${i * 0.6}s` }}>
            z
          </text>
        ))}
      </g>
    ),
  },
  juggle: {
    id: "juggle",
    ms: 4200,
    Overlay: () => (
      <g className="bd-balls">
        <g className="bd-orbit">
          <circle cx="16" cy="-6" r="1.7" fill={ACCENT} />
          <circle cx="21.2" cy="3" r="1.7" fill="currentColor" />
          <circle cx="10.8" cy="3" r="1.7" fill={ACCENT} opacity={0.6} />
        </g>
      </g>
    ),
  },
  sticky: {
    id: "sticky",
    ms: 4400,
    Overlay: () => (
      <g className="bd-note">
        <path d="M27 30.5 h9 v6.2 l-2.8 2.8 h-6.2 z" {...thin} fill={ACCENT} fillOpacity={0.3} strokeWidth={0.8} />
        <path d="M36 36.7 h-2.8 v2.8" {...thin} strokeWidth={0.8} />
        <path d="M28.8 33 h5 M28.8 35 h3.4" {...thin} strokeWidth={0.6} opacity={0.7} />
      </g>
    ),
  },
  jump: {
    id: "jump",
    ms: 2600,
    Overlay: () => (
      <g fill={ACCENT}>
        {[
          [5, 6],
          [28, 1],
          [30, 14],
        ].map(([x, y], i) => (
          <g key={i} transform={`translate(${x} ${y})`}>
            <path
              className="bd-spark"
              style={{ animationDelay: `${i * 0.08}s` }}
              d="M0 -2.4 L0.6 -0.6 L2.4 0 L0.6 0.6 L0 2.4 L-0.6 0.6 L-2.4 0 L-0.6 -0.6 Z"
            />
          </g>
        ))}
      </g>
    ),
  },
  peek: { id: "peek", ms: 4200, noWalk: true },
  clipboard: {
    id: "clipboard",
    ms: 4000,
    Held: () => (
      <g className="bd-held">
        <rect x="-1" y="-12" width="8.5" height="11.5" rx="0.9" {...thin} fill={BG} />
        <rect x="1.6" y="-13" width="3.4" height="2" rx="0.5" fill="currentColor" />
        <path d="M0.8 -9 h5 M0.8 -7 h3.6" {...thin} strokeWidth={0.6} opacity={0.7} />
        <path
          className="bd-check"
          d="M1 -4.2 l1.4 1.4 l3 -3"
          stroke={ACCENT}
          strokeWidth={1.1}
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    ),
  },
  puddle: {
    id: "puddle",
    ms: 4600,
    Overlay: () => (
      <>
        <ellipse className="bd-puddle" cx="19" cy="39.6" rx="7" ry="1.5" fill={ACCENT} opacity={0.35} />
        <g transform="translate(-17 26)">
          <g className="bd-dizzy">
            <circle cx="-3" cy="0" r="0.9" fill="currentColor" />
            <circle cx="3" cy="0" r="0.9" fill={ACCENT} />
          </g>
        </g>
      </>
    ),
  },
};

export const GAG_IDS = Object.keys(GAGS) as GagId[];
