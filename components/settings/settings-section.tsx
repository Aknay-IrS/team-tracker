import { useId } from "react";
import { cn } from "@/lib/utils";

/**
 * One settings group: label + description on the left, controls on the right (stacked on small screens).
 * Sections are separated by a hairline so the page reads as a single left-aligned column.
 */
export function SettingsSection({
  title,
  description,
  children,
  className,
}: {
  title: string;
  description?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className={cn(
        "grid gap-x-10 gap-y-4 border-t py-8 first:border-t-0 first:pt-2 lg:grid-cols-[15rem_minmax(0,1fr)]",
        className,
      )}
    >
      <div className="space-y-1 lg:pt-1">
        <h2 id={id} className="text-[15px] font-semibold tracking-tight">
          {title}
        </h2>
        {description && <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>}
      </div>
      <div className="min-w-0 space-y-4">{children}</div>
    </section>
  );
}

/** Compact card footer: optional hint on the left, actions on the right, on a faint muted band. */
export function SettingsFooter({ hint, children }: { hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t bg-muted/40 px-6 py-3">
      <p className="text-xs text-muted-foreground">{hint}</p>
      <div className="ml-auto flex items-center gap-2">{children}</div>
    </div>
  );
}
