"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { RuleRow, emptyRule, type Person } from "@/components/access/rule-editor";
import { getSectionRules, listGroups, saveSectionRule, type GroupView } from "@/app/actions/access";
import { PROJECT_SECTIONS, type NavRule } from "@/lib/nav-items";

const HINTS: Record<string, string> = {
  dashboard: "Charts: progress, the running sprint, releases and bugs.",
  backlog: "Ranked backlog, sprints, planning, sprint reviews and retros.",
  stories: "User stories with their tasks and sub-tasks.",
  releases: "Releases with their sprints, stories and bugs.",
  bugs: "Every bug in the project.",
};

/** Project owner / admin: switch project sections on or off and choose who sees each (Tuleap: services). */
export function SectionsDialog({ projectId, members, children }: { projectId: string; members: Person[]; children: React.ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<{ rules: NavRule[]; groups: GroupView[] } | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    Promise.all([getSectionRules(projectId), listGroups()])
      .then(([rules, groups]) => {
        if (!cancelled && rules) setData({ rules, groups });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [projectId, open, version]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] gap-0 overflow-y-auto p-0 sm:max-w-2xl">
        <DialogHeader className="gap-1 border-b px-6 pt-5 pb-4">
          <DialogTitle className="text-lg font-semibold tracking-tight">Project sections</DialogTitle>
          <DialogDescription className="text-xs">
            Switch sections off for everyone, or show them only to some groups or people. You and admins always see every section that is on.
          </DialogDescription>
        </DialogHeader>
        {!data ? (
          <div className="m-6 h-40 animate-pulse rounded-md bg-muted/60" aria-busy="true" aria-label="Loading" />
        ) : (
          <ul className="divide-y">
            {PROJECT_SECTIONS.map((s) => {
              const rule = data.rules.find((r) => r.item === s.key) ?? emptyRule(s.key);
              return (
                <RuleRow
                  key={`${s.key}:${JSON.stringify(rule)}`}
                  label={s.label}
                  hint={HINTS[s.key]}
                  rule={rule}
                  groups={data.groups}
                  people={members}
                  testId={`section-${s.key}`}
                  onSave={async (r) => {
                    const res = await saveSectionRule(projectId, r);
                    if (res.ok) {
                      setVersion((v) => v + 1);
                      router.refresh();
                    }
                    return res.ok ? { ok: true } : { ok: false, error: res.error };
                  }}
                />
              );
            })}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
