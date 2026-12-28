"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2Icon, UsersIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SubjectPicker, type Person, type Subject } from "@/components/access/rule-editor";
import {
  addProjectPeople,
  getProjectPeople,
  listGroups,
  removeProjectPerson,
  setProjectGroup,
  type GroupView,
} from "@/app/actions/access";

type People = Extract<Awaited<ReturnType<typeof getProjectPeople>>, { ok: true }>;

/**
 * Who is on the project (Tuleap: project members). Only people on a project can see it and everything in it.
 * People come in by hand or through a group; managers add and remove both.
 */
export function MembersTab({ projectId, members }: { projectId: string; members: Person[] }) {
  const router = useRouter();
  const [data, setData] = useState<People | null>(null);
  const [groups, setGroups] = useState<GroupView[]>([]);
  const [version, setVersion] = useState(0);
  const [adding, setAdding] = useState<Subject[]>([]);
  const [pending, start] = useTransition();
  const reload = useCallback(() => {
    setVersion((v) => v + 1);
    router.refresh();
  }, [router]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([getProjectPeople(projectId), listGroups()])
      .then(([p, g]) => {
        if (cancelled) return;
        if (p.ok) setData(p);
        setGroups(g);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [projectId, version]);

  if (!data) return <div className="h-48 animate-pulse rounded-lg bg-muted/60" aria-busy="true" aria-label="Loading members" />;

  const byId = new Map(members.map((m) => [m.id, m]));
  const groupName = (id: string) => groups.find((g) => g.id === id)?.name ?? "Group";
  const people = [...data.people].sort((a, b) => (byId.get(a.userId)?.name ?? "").localeCompare(byId.get(b.userId)?.name ?? ""));

  function add() {
    if (!adding.length) return;
    start(async () => {
      const userIds = adding.filter((s) => s.kind === "user").map((s) => s.id);
      const groupIds = adding.filter((s) => s.kind === "group").map((s) => s.id);
      if (userIds.length) {
        const r = await addProjectPeople(projectId, userIds);
        if (!r.ok) return void toast.error(r.error);
      }
      for (const g of groupIds) {
        const r = await setProjectGroup(projectId, g, true);
        if (!r.ok) return void toast.error(r.error);
      }
      toast.success("Added to the project");
      setAdding([]);
      reload();
    });
  }

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, done: string) =>
    start(async () => {
      const r = await fn();
      if (r.ok) {
        toast.success(done);
        reload();
      } else toast.error(r.error ?? "Something went wrong.");
    });

  return (
    <div className="space-y-6">
      <p className="max-w-2xl text-sm text-muted-foreground">
        Only people on this project can see it, with its backlog, sprints, releases, epics and bugs. Admins see every project.
      </p>

      {data.canManage && (
        <section aria-label="Add people or groups" className="space-y-2 rounded-lg border p-4">
          <h3 className="text-sm font-medium">Add people or groups</h3>
          <SubjectPicker
            value={adding}
            onChange={setAdding}
            groups={groups.filter((g) => !data.groupIds.includes(g.id))}
            people={members.filter((m) => !data.people.some((p) => p.userId === m.id && p.direct))}
            label="people to add"
          />
          {adding.length > 0 && (
            <Button size="sm" onClick={add} disabled={pending}>
              {pending && <Loader2Icon className="animate-spin" />}
              Add {adding.length}
            </Button>
          )}
        </section>
      )}

      <section aria-labelledby="pm-groups" className="space-y-2">
        <h3 id="pm-groups" className="text-sm font-medium">
          Groups <span className="text-muted-foreground tabular-nums">{data.groupIds.length}</span>
        </h3>
        {data.groupIds.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            No groups. {data.canManage ? "Add a group and everyone in it joins the project; people added to the group later join too." : ""}
          </p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {data.groupIds.map((gid) => {
              const g = groups.find((x) => x.id === gid);
              return (
                <li key={gid} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                  <UsersIcon className="size-4 text-muted-foreground" aria-hidden />
                  <span className="min-w-0 flex-1 truncate font-medium">{groupName(gid)}</span>
                  <span className="text-xs text-muted-foreground tabular-nums">{g?.memberIds.length ?? 0} people</span>
                  {data.canManage && (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      disabled={pending}
                      aria-label={`Remove group ${groupName(gid)}`}
                      onClick={() => run(() => setProjectGroup(projectId, gid, false), "Group removed")}
                    >
                      <XIcon />
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-labelledby="pm-people" className="space-y-2">
        <h3 id="pm-people" className="text-sm font-medium">
          People <span className="text-muted-foreground tabular-nums">{people.length}</span>
        </h3>
        <ul className="divide-y rounded-lg border">
          {people.map((p) => {
            const m = byId.get(p.userId);
            const via = p.groups.map(groupName);
            return (
              <li key={p.userId} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm" data-testid="project-person">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{m?.name ?? "Former user"}</span>
                  <span className="block truncate text-xs text-muted-foreground">{m?.email}</span>
                </span>
                <span className="flex flex-wrap gap-1 text-xs">
                  {data.ownerId === p.userId && <Tag>Owner</Tag>}
                  {p.direct && data.ownerId !== p.userId && <Tag>Added by hand</Tag>}
                  {via.map((v) => (
                    <Tag key={v}>via {v}</Tag>
                  ))}
                </span>
                {data.canManage && p.direct && data.ownerId !== p.userId && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    disabled={pending}
                    aria-label={`Remove ${m?.name ?? "person"}`}
                    onClick={() =>
                      run(
                        () => removeProjectPerson(projectId, p.userId),
                        via.length ? `Still on the project through ${via.join(", ")}` : "Removed from the project",
                      )
                    }
                  >
                    <XIcon />
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

function Tag({ children }: { children: React.ReactNode }) {
  return <span className="rounded-[4px] bg-muted px-1.5 py-px text-muted-foreground">{children}</span>;
}
