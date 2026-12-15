import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";
import { CHARACTERS, type CharacterId } from "./characters";
import { GAGS, type GagId } from "./gags";
import { BUDDY_CSS } from "./styles";

/** The stylesheet, hoisted and deduplicated by React however many figures render. */
export function BuddyStyles() {
  return (
    <style href="tt-buddy" precedence="low">
      {BUDDY_CSS}
    </style>
  );
}

/** One buddy, either walking (in place) or doing a gag. Purely decorative. */
export function BuddyFigure({
  character,
  mode,
  gag,
  flip,
  className,
  style,
}: {
  character: CharacterId;
  mode: "walk" | "gag";
  gag?: GagId;
  flip?: boolean;
  className?: string;
  style?: CSSProperties;
}) {
  const Char = CHARACTERS.find((c) => c.id === character) ?? CHARACTERS[0];
  const g = mode === "gag" && gag ? GAGS[gag] : undefined;
  return (
    <span
      className={cn("bd-fig", className)}
      data-mode={mode}
      data-gag={g?.id}
      data-flip={flip && !g ? "" : undefined}
      style={{ ...style, ["--bd-d" as string]: g ? `${g.ms}ms` : undefined }}
      aria-hidden
    >
      <BuddyStyles />
      <svg viewBox="0 0 32 40" focusable="false" aria-hidden>
        <g className={`bd-kind-${Char.id}`}>
          <Char.Body held={g?.Held ? <g.Held /> : undefined} />
        </g>
        {g?.Overlay && <g.Overlay />}
      </svg>
    </span>
  );
}
