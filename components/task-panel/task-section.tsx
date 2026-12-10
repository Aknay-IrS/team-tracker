/** Shared section frame + placeholder used by stubs. Sections may reuse `TaskSection` for a consistent heading. */
export function TaskSection({
  title,
  actions,
  children,
}: {
  title: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section aria-label={title} className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{title}</h3>
        {actions}
      </div>
      {children}
    </section>
  );
}

export function SectionStub({ title }: { title: string }) {
  return (
    <TaskSection title={title}>
      <p className="text-xs text-muted-foreground/70">Coming soon.</p>
    </TaskSection>
  );
}
