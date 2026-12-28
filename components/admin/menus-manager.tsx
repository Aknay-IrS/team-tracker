"use client";

import { useRouter } from "next/navigation";
import { RuleRow, emptyRule, type Person } from "@/components/access/rule-editor";
import { saveMenuRule, type GroupView } from "@/app/actions/access";
import { MENU_ITEMS, type NavRule } from "@/lib/nav-items";

const HINTS: Record<string, string> = {
  agile: "Each person's projects in the sidebar, with Backlog, Releases, Epics, Bugs and current sprints.",
  projects: "The projects list. Project pages stay reachable from Agile and links.",
};

export function MenusManager({ rules, groups, people }: { rules: NavRule[]; groups: GroupView[]; people: Person[] }) {
  const router = useRouter();
  return (
    <ul className="divide-y rounded-xl border bg-card">
      {MENU_ITEMS.map((m) => {
        const rule = rules.find((r) => r.item === m.key) ?? emptyRule(m.key);
        return (
          <RuleRow
            key={`${m.key}:${JSON.stringify(rule)}`}
            label={m.label}
            hint={HINTS[m.key]}
            rule={rule}
            groups={groups}
            people={people}
            testId={`menu-${m.key}`}
            onSave={async (r) => {
              const res = await saveMenuRule(r);
              if (res.ok) router.refresh();
              return res.ok ? { ok: true } : { ok: false, error: res.error };
            }}
          />
        );
      })}
    </ul>
  );
}
