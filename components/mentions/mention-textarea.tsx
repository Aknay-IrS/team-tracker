"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { tokenName, type MentionPerson } from "./format";
import { PersonAvatar } from "./people";

export type MentionCandidate = MentionPerson & { email?: string };

type Query = { start: number; text: string };

/** The "@query" right before the caret, if any (start of text or after whitespace / punctuation). */
function queryAt(value: string, caret: number): Query | null {
  const before = value.slice(0, caret);
  const m = /(^|[\s(])@([^\s@]{0,30})$/u.exec(before);
  if (!m) return null;
  return { start: caret - m[2].length - 1, text: m[2] };
}

function matches(p: MentionCandidate, q: string) {
  if (!q) return true;
  const needle = q.toLowerCase();
  return (
    p.name.toLowerCase().split(/\s+/).some((w) => w.startsWith(needle)) ||
    p.name.toLowerCase().startsWith(needle) ||
    (p.email?.toLowerCase().startsWith(needle) ?? false)
  );
}

/**
 * Textarea with an "@" autocomplete. Picking a person inserts "@Name " and adds them
 * to `picked`; convert with `toStorage(value, picked)` before saving.
 * Keyboard: ↑/↓ to move, Enter or Tab to pick, Esc to dismiss. ⌘/Ctrl+Enter calls `onSubmit`.
 */
export function MentionTextarea({
  value,
  onChange,
  picked,
  onPickedChange,
  people,
  meId,
  onSubmit,
  onCancel,
  onBlur,
  className,
  ...rest
}: {
  value: string;
  onChange: (v: string) => void;
  picked: MentionPerson[];
  onPickedChange: (p: MentionPerson[]) => void;
  people: MentionCandidate[];
  meId?: string;
  onSubmit?: () => void;
  onCancel?: () => void;
  className?: string;
} & Omit<React.ComponentProps<"textarea">, "value" | "onChange" | "onSubmit">) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const listId = useId();
  const [query, setQuery] = useState<Query | null>(null);
  const [active, setActive] = useState(0);

  const options = useMemo(() => {
    if (!query) return [];
    return people
      .filter((p) => p.id !== meId && matches(p, query.text))
      .slice(0, 8);
  }, [people, query, meId]);
  const open = Boolean(query) && options.length > 0;
  const activeIndex = Math.min(active, Math.max(options.length - 1, 0));

  // Escape must close the list (or cancel an edit) without closing the surrounding
  // sheet/dialog. Radix listens on the document in the capture phase, so intercept
  // earlier, on the window, and only for this textarea.
  const escRef = useRef<{ open: boolean; onCancel?: () => void }>({ open: false });
  useEffect(() => {
    escRef.current = { open, onCancel };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.target !== ref.current) return;
      const { open: listOpen, onCancel: cancel } = escRef.current;
      if (!listOpen && !cancel) return;
      e.preventDefault();
      e.stopPropagation();
      if (listOpen) setQuery(null);
      else cancel?.();
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, []);

  function sync(el: HTMLTextAreaElement) {
    const q = el.selectionStart === el.selectionEnd ? queryAt(el.value, el.selectionStart) : null;
    setQuery((prev) => (prev?.start === q?.start && prev?.text === q?.text ? prev : q));
    if (!q || q.start !== query?.start || q.text !== query?.text) setActive(0);
  }

  function pick(p: MentionCandidate) {
    const el = ref.current;
    if (!el || !query) return;
    const insert = `@${tokenName(p.name)} `;
    const end = query.start + 1 + query.text.length;
    const next = value.slice(0, query.start) + insert + value.slice(end);
    onChange(next);
    if (!picked.some((x) => x.id === p.id)) onPickedChange([...picked, { id: p.id, name: tokenName(p.name) }]);
    setQuery(null);
    const caret = query.start + insert.length;
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(caret, caret);
    });
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (open) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const d = e.key === "ArrowDown" ? 1 : -1;
        setActive((activeIndex + d + options.length) % options.length);
        return;
      }
      if ((e.key === "Enter" && !e.metaKey && !e.ctrlKey) || e.key === "Tab") {
        e.preventDefault();
        pick(options[activeIndex]);
        return;
      }
    }
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      onSubmit?.();
      return;
    }
  }

  return (
    <div className="relative">
      <Textarea
        ref={ref}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          sync(e.target);
        }}
        onSelect={(e) => sync(e.currentTarget)}
        onKeyDown={onKeyDown}
        onBlur={(e) => {
          setTimeout(() => setQuery(null), 120);
          onBlur?.(e);
        }}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? `${listId}-${activeIndex}` : undefined}
        className={cn("resize-none text-sm", className)}
        {...rest}
      />
      {open && (
        <ul
          id={listId}
          role="listbox"
          aria-label="People to mention"
          className="absolute top-full left-0 z-50 mt-1 max-h-64 w-full max-w-72 overflow-y-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-md"
        >
          {options.map((p, i) => (
            <li
              key={p.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === activeIndex}
              onMouseDown={(e) => {
                e.preventDefault(); // keep focus in the textarea
                pick(p);
              }}
              onMouseEnter={() => setActive(i)}
              className={cn(
                "flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm",
                i === activeIndex && "bg-accent text-accent-foreground",
              )}
            >
              <PersonAvatar name={p.name} className="size-5" />
              <span className="min-w-0 flex-1 truncate font-medium">{p.name}</span>
              {p.email && <span className="max-w-[45%] truncate text-xs text-muted-foreground">{p.email}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
