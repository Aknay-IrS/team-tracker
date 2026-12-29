"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  CalendarIcon,
  CalendarRangeIcon,
  ChevronDownIcon,
  CopyIcon,
  FileTextIcon,
  ListPlusIcon,
  Loader2Icon,
  MoreHorizontalIcon,
  PackageCheckIcon,
  PackageIcon,
  PencilIcon,
  PlayIcon,
  PlusIcon,
  RotateCcwIcon,
  Trash2Icon,
  TrendingUpIcon,
  WandSparklesIcon,
  XIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { EmptyState } from "@/components/page-header";
import { LOZENGE, StatusBadge } from "@/components/tasks/badges";
import { PointsChip, TaskTypeIcon } from "@/components/tasks/type-icon";
import { TONE_CLASS, deadlineLabel } from "@/components/projects/project-bits";
import { shortDay } from "@/components/projects/dates";
import { useOpenTask } from "@/components/task-panel/use-open-task";
import { addToRelease, deleteRelease, saveReleaseNotes, setReleaseStatus, setTaskRelease } from "@/app/actions/releases";
import type { ReleaseStatus } from "@/lib/db/schema";
import type { PlanTask } from "@/lib/planning";
import type { ReleaseView, ReleasesData } from "@/lib/releases";
import { nextReleaseName } from "@/lib/release-name";
import { cn } from "@/lib/utils";
import { BurndownChart } from "./burndown-chart";
import { DeadlineBadge } from "./deadline-forecast";
import { ReleaseDialog } from "./release-dialog";
import { QuickAdd } from "./plan-task-row";
import { ProgressBar, plural, pts } from "./shared";

const STATUS_LABEL: Record<ReleaseStatus, string> = { planned: "Planned", in_progress: "In progress", released: "Released" };
const STATUS_TONE: Record<ReleaseStatus, string> = {
  planned: "bg-muted text-muted-foreground",
  in_progress: "bg-primary/10 text-primary",
  released: "bg-success/12 text-[color-mix(in_oklch,var(--success)_78%,black)] dark:text-success",
};

export function ReleasesView({ projectId, canManage, data }: { projectId: string; canManage: boolean; data: ReleasesData }) {
  const suggested = nextReleaseName(data.releases.map((r) => r.name));
  const open = data.releases.filter((r) => r.status !== "released");
  const shipped = data.releases.filter((r) => r.status === "released");

  if (!data.releases.length) {
    return (
      <EmptyState
        icon={PackageIcon}
        title="No releases yet"
        description="A release is a version you ship, like v1.4. Put epics, stories and bugs in it to track progress, see a burnup and get release notes."
        action={
          canManage ? (
            <ReleaseDialog projectId={projectId} suggestedName={suggested}>
              <Button variant="outline">
                <PlusIcon /> New release
              </Button>
            </ReleaseDialog>
          ) : undefined
        }
      />
    );
  }

  const card = (r: ReleaseView) => (
    <ReleaseCard key={r.id} release={r} data={data} canManage={canManage} projectId={projectId} />
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-0.5">
          <h2 className="text-base font-semibold tracking-tight">Releases</h2>
          <p className="text-xs text-muted-foreground">
            Children of an item come along with it. Points count once, at the highest level that has them.
          </p>
        </div>
        {canManage && (
          <ReleaseDialog projectId={projectId} suggestedName={suggested}>
            <Button size="sm" variant="outline">
              <PlusIcon /> New release
            </Button>
          </ReleaseDialog>
        )}
      </div>
      {open.length > 0 ? (
        <div className="space-y-3">{open.map(card)}</div>
      ) : (
        <p className="rounded-lg border border-dashed bg-muted/30 px-4 py-4 text-sm text-muted-foreground">
          Everything has shipped. Create the next release to keep planning.
        </p>
      )}
      {shipped.length > 0 && (
        <section aria-labelledby="releases-shipped" className="space-y-3">
          <h3 id="releases-shipped" className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            Released <span className="tabular-nums">· {shipped.length}</span>
          </h3>
          <div className="space-y-3">{shipped.map(card)}</div>
        </section>
      )}
    </div>
  );
}

export function ReleaseCard({
  release: r,
  data,
  canManage,
  projectId,
}: {
  release: ReleaseView;
  data: ReleasesData;
  canManage: boolean;
  projectId: string;
}) {
  const [panel, setPanel] = useState<"items" | "burnup" | null>(r.status === "in_progress" ? "items" : null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(false);
  const [picking, setPicking] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [confirm, setConfirm] = useState<"delete" | "release" | null>(null);
  const [pending, start] = useTransition();
  const { open } = useOpenTask();
  const shipped = r.status === "released";
  const c = r.counts;
  const pct = c.items ? Math.round((c.done / c.items) * 100) : 0;
  const deadline = !shipped ? deadlineLabel(r.releaseDate, data.today, "active") : null;
  const notDone = c.items - c.done;

  function act(fn: () => Promise<{ ok: boolean; error?: string }>, success: string) {
    start(async () => {
      const res = await fn();
      if (!res.ok) toast.error(res.error ?? "Something went wrong.");
      else toast.success(success);
    });
  }

  const release = () => act(() => setReleaseStatus(r.id, "released"), `${r.name} released`);

  const typeChips = (
    [
      ["epic", "Epics"],
      ["story", "Stories"],
      ["task", "Tasks"],
    ] as const
  ).filter(([t]) => c.byType[t].total > 0);

  return (
    <article
      aria-labelledby={`release-${r.id}`}
      className={cn("overflow-hidden rounded-lg border bg-card shadow-xs", pending && "opacity-70", shipped && "bg-muted/30")}
    >
      <div className="space-y-3 p-4">
        <div className="flex items-start gap-2.5">
          {shipped ? (
            <PackageCheckIcon className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
          ) : (
            <PackageIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
          )}
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h3 id={`release-${r.id}`} className="text-[15px] leading-snug font-semibold break-words">
                {r.name}
              </h3>
              <span className={cn(LOZENGE, STATUS_TONE[r.status])}>{STATUS_LABEL[r.status]}</span>
              {r.forecast && c.items > 0 && <DeadlineBadge f={r.forecast} />}
            </div>
            <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground tabular-nums">
              <CalendarIcon className="size-3" aria-hidden />
              {shipped && r.releasedDay ? (
                <span>Released {shortDay(r.releasedDay, data.today)}</span>
              ) : r.releaseDate ? (
                <>
                  <span>
                    {r.startDate ? `${shortDay(r.startDate, data.today)} – ` : "Ships "}
                    {shortDay(r.releaseDate, data.today)}
                  </span>
                  {deadline && (
                    <>
                      <span aria-hidden>·</span>
                      <span className={cn("font-medium", TONE_CLASS[deadline.tone])}>{deadline.text}</span>
                    </>
                  )}
                </>
              ) : (
                <span>No release date</span>
              )}
            </p>
          </div>
          {canManage && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" className="-mt-1 -mr-1.5 size-7 text-muted-foreground" aria-label={`${r.name} options`}>
                  <MoreHorizontalIcon className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => setEditing(true)}>
                  <PencilIcon /> Edit
                </DropdownMenuItem>
                {r.status === "planned" && (
                  <DropdownMenuItem onSelect={() => act(() => setReleaseStatus(r.id, "in_progress"), `${r.name} started`)}>
                    <PlayIcon /> Start work
                  </DropdownMenuItem>
                )}
                {!shipped && (
                  <DropdownMenuItem onSelect={() => (notDone > 0 ? setConfirm("release") : release())}>
                    <PackageCheckIcon /> Mark released
                  </DropdownMenuItem>
                )}
                {shipped && (
                  <DropdownMenuItem onSelect={() => act(() => setReleaseStatus(r.id, "in_progress"), `${r.name} reopened`)}>
                    <RotateCcwIcon /> Reopen
                  </DropdownMenuItem>
                )}
                {r.status === "in_progress" && (
                  <DropdownMenuItem onSelect={() => act(() => setReleaseStatus(r.id, "planned"), `${r.name} moved back to planned`)}>
                    <RotateCcwIcon /> Back to planned
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={() => setConfirm("delete")}>
                  <Trash2Icon /> Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>

        {r.description && <p className="line-clamp-3 text-sm whitespace-pre-wrap text-muted-foreground">{r.description}</p>}

        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between gap-3 text-xs text-muted-foreground tabular-nums">
            {!c.items ? (
              <span>Nothing in this release yet</span>
            ) : (
              <span>
                <span className="font-semibold text-foreground">{c.done}</span> of {plural(c.items, "item")} done
                {c.points > 0 && (
                  <>
                    {" "}
                    · {c.donePoints} of {pts(c.points)}
                  </>
                )}
              </span>
            )}
            <span className="font-medium text-foreground">{pct}%</span>
          </div>
          <ProgressBar value={c.done} max={c.items} label={`${r.name} progress`} barClassName={shipped ? "bg-success" : undefined} />
        </div>

        {c.items > 0 && (
          <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-muted-foreground" aria-label="What's in it">
            {typeChips.map(([t, label]) => (
              <li key={t} className="flex items-center gap-1.5 tabular-nums">
                <TaskTypeIcon type={t} showTask />
                {label} <span className="font-medium text-foreground">{c.byType[t].done}/{c.byType[t].total}</span>
              </li>
            ))}
            {c.byType.bug.total > 0 && (
              <li className="flex items-center gap-1.5 tabular-nums">
                <TaskTypeIcon type="bug" />
                Bugs{" "}
                <span className={cn("font-medium", c.bugsOpen ? "text-destructive" : "text-foreground")}>{c.bugsOpen} open</span>
                <span aria-hidden>·</span>
                <span className="font-medium text-foreground">{c.bugsFixed} fixed</span>
              </li>
            )}
          </ul>
        )}

        {r.sprints.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-muted-foreground">Sprints:</span>
            {r.sprints.map((s) => (
              <span
                key={s.id}
                className={cn(
                  "rounded-full border px-2 py-0.5 tabular-nums",
                  s.status === "active" ? "border-primary/40 bg-primary/5 text-primary" : "text-muted-foreground",
                )}
                title={`${shortDay(s.startDate, data.today)} – ${shortDay(s.endDate, data.today)}${s.items ? ` · ${plural(s.items, "item")}` : ""}`}
              >
                {s.name}
                {s.status === "active" && " · active"}
                {s.status === "completed" && " · done"}
              </span>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <Button
            variant="ghost"
            size="sm"
            className="-ml-2 h-7 px-2 text-xs text-muted-foreground"
            aria-expanded={panel === "items"}
            onClick={() => setPanel((p) => (p === "items" ? null : "items"))}
            disabled={!r.items.length}
          >
            <ChevronDownIcon className={cn("transition-transform", panel !== "items" && "-rotate-90")} />
            {r.items.length ? `${panel === "items" ? "Hide" : "Show"} items` : "No items"}
          </Button>
          {r.burnup && (
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs text-muted-foreground"
              aria-expanded={panel === "burnup"}
              onClick={() => setPanel((p) => (p === "burnup" ? null : "burnup"))}
            >
              <TrendingUpIcon /> Charts
            </Button>
          )}
          <Button variant="ghost" size="sm" className="h-7 px-2 text-xs text-muted-foreground" asChild>
            <Link href={`/projects/${projectId}/releases/${r.id}`}>
              <CalendarRangeIcon /> Planning
            </Link>
          </Button>
          <Button variant="ghost" size="sm" className="h-7 px-2 text-xs text-muted-foreground" onClick={() => setNotesOpen(true)}>
            <FileTextIcon /> Release notes
          </Button>
          {!shipped && (
            <div className="ml-auto flex gap-1.5">
              <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => setPicking(true)}>
                <ListPlusIcon /> Add existing
              </Button>
              <Button
                size="sm"
                className="h-7 text-xs"
                aria-expanded={adding}
                onClick={() => setAdding((x) => !x)}
              >
                <PlusIcon /> New item
              </Button>
            </div>
          )}
        </div>
      </div>

      {adding && !shipped && (
        <div className="border-t bg-muted/20">
          <QuickAdd projectId={projectId} releaseId={r.id} label={r.name} onAdded={() => setPanel("items")} />
        </div>
      )}

      {panel === "burnup" && r.burnup && (
        <div className="grid gap-6 border-t px-4 py-4 lg:grid-cols-2">
          <BurndownChart data={r.burnup} mode="up" title="Release burnup" noun="release" />
          <BurndownChart data={r.burnup} mode="down" title="Release burndown" noun="release" />
        </div>
      )}

      {panel === "items" && r.items.length > 0 && (
        <ul className="divide-y border-t" aria-label={`Items in ${r.name}`}>
          {r.items.map((t) => (
            <li key={t.id}>
              <ItemRow task={t} onOpen={open} onRemove={shipped ? undefined : () => act(() => setTaskRelease(t.id, null), `${t.key} taken out of ${r.name}`)} releaseName={r.name} />
              {r.childrenOf[t.id] && (
                <ul className="border-t border-dashed bg-muted/20" aria-label={`Under ${t.key}`}>
                  {r.childrenOf[t.id].map((ch) => (
                    <li key={ch.id}>
                      <ItemRow task={ch} onOpen={open} nested />
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <ReleaseDialog
          projectId={projectId}
          release={{ id: r.id, name: r.name, description: r.description, startDate: r.startDate, releaseDate: r.releaseDate }}
          open
          onOpenChange={setEditing}
        />
      )}
      {picking && <ItemPicker release={r} data={data} onClose={() => setPicking(false)} />}
      {notesOpen && <NotesDialog release={r} canManage={canManage} onClose={() => setNotesOpen(false)} />}

      <AlertDialog open={confirm !== null} onOpenChange={(o) => !o && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm === "delete" ? `Delete “${r.name}”?` : `Release ${r.name} with ${plural(notDone, "item")} not done?`}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirm === "delete"
                ? c.items
                  ? `Its ${plural(r.items.length, "item")} stay in the project, just without a release.`
                  : "It has nothing in it."
                : "They stay in this release and are listed under “Not finished” in the release notes. You can move them to the next release first instead."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            {confirm === "delete" ? (
              <AlertDialogAction
                onClick={() => act(() => deleteRelease(r.id), "Release deleted")}
                className="bg-destructive text-white hover:bg-destructive/90"
              >
                Delete release
              </AlertDialogAction>
            ) : (
              <AlertDialogAction onClick={release}>Release anyway</AlertDialogAction>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </article>
  );
}

function ItemRow({
  task: t,
  onOpen,
  onRemove,
  releaseName,
  nested = false,
}: {
  task: PlanTask;
  onOpen: (key: string) => void;
  onRemove?: () => void;
  releaseName?: string;
  nested?: boolean;
}) {
  return (
    <div className={cn("flex min-h-10 items-center gap-2.5 px-4 py-1.5", nested && "min-h-9 pl-9")}>
      <TaskTypeIcon type={t.type} showTask />
      <span className="w-14 shrink-0 font-mono text-[11px] text-muted-foreground">{t.key}</span>
      <button
        type="button"
        onClick={() => onOpen(t.key)}
        title={t.title}
        className={cn(
          "min-w-0 flex-1 truncate rounded-sm text-left hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
          nested ? "text-[13px]" : "text-sm",
          t.status === "done" && "text-muted-foreground line-through decoration-muted-foreground/50",
        )}
      >
        {t.title}
      </button>
      <StatusBadge status={t.status} label={t.statusName} className="hidden sm:inline-flex" />
      <span className="flex w-7 shrink-0 justify-end">
        <PointsChip points={t.points} />
      </span>
      {onRemove ? (
        <Button
          variant="ghost"
          size="icon-sm"
          className="-mr-2 size-7 text-muted-foreground hover:text-destructive"
          aria-label={`Take ${t.key} out of ${releaseName}`}
          onClick={onRemove}
        >
          <XIcon className="size-3.5" />
        </Button>
      ) : (
        <span className="-mr-2 size-7 shrink-0" aria-hidden />
      )}
    </div>
  );
}

function ItemPicker({ release, data, onClose }: { release: ReleaseView; data: ReleasesData; onClose: () => void }) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pending, start] = useTransition();
  const options = data.candidates.filter((t) => t.releaseId !== release.id);
  const typeRank = { epic: 0, story: 1, bug: 2, task: 3, subtask: 4 } as const;
  const sorted = [...options].sort((a, b) => typeRank[a.type] - typeRank[b.type] || (a.status === "done" ? 1 : 0) - (b.status === "done" ? 1 : 0));

  function toggle(id: string) {
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function submit() {
    start(async () => {
      const res = await addToRelease(release.id, [...selected]);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`${plural(selected.size, "item")} added to ${release.name}`);
      onClose();
    });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="gap-0 p-0 sm:max-w-lg">
        <DialogHeader className="gap-1 border-b px-6 pt-5 pb-4">
          <DialogTitle className="text-lg font-semibold tracking-tight">Add to {release.name}</DialogTitle>
          <DialogDescription className="text-xs">
            Pick epics, stories, bugs or tasks. Their children come along. An item is in one release at a time.
          </DialogDescription>
        </DialogHeader>
        <div className="px-6 py-4">
          <Command className="rounded-md border">
            <CommandInput placeholder="Search by key or title…" />
            <CommandList className="max-h-72">
              <CommandEmpty>Nothing found.</CommandEmpty>
              <CommandGroup>
                {sorted.map((t) => {
                  const checked = selected.has(t.id);
                  const other = t.releaseId ? data.releaseNames[t.releaseId] : null;
                  return (
                    <CommandItem
                      key={t.id}
                      value={`${t.key} ${t.title} ${t.type}`}
                      onSelect={() => toggle(t.id)}
                      aria-checked={checked}
                      className="gap-2.5 py-1.5"
                    >
                      <Checkbox checked={checked} aria-hidden tabIndex={-1} className="pointer-events-none" />
                      <TaskTypeIcon type={t.type} showTask />
                      <span className="w-14 shrink-0 font-mono text-[11px] text-muted-foreground">{t.key}</span>
                      <span className={cn("min-w-0 flex-1 truncate", t.status === "done" && "text-muted-foreground line-through")}>{t.title}</span>
                      {other && <span className="max-w-28 truncate text-[11px] text-muted-foreground">in {other}</span>}
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            </CommandList>
          </Command>
        </div>
        <DialogFooter className="gap-2 border-t bg-muted/40 px-6 py-3">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" onClick={submit} disabled={pending || !selected.size}>
            {pending && <Loader2Icon className="animate-spin" />}
            {selected.size ? `Add ${plural(selected.size, "item")}` : "Add items"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function NotesDialog({ release, canManage, onClose }: { release: ReleaseView; canManage: boolean; onClose: () => void }) {
  const [text, setText] = useState(release.notes ?? release.draftNotes);
  const [pending, start] = useTransition();
  const saved = release.notes !== null;

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Release notes copied");
    } catch {
      toast.error("Couldn't copy. Select the text and copy it instead.");
    }
  }

  function save() {
    start(async () => {
      const res = await saveReleaseNotes(release.id, text);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Release notes saved");
      onClose();
    });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="gap-0 p-0 sm:max-w-2xl">
        <DialogHeader className="gap-1 border-b px-6 pt-5 pb-4">
          <DialogTitle className="text-lg font-semibold tracking-tight">Release notes · {release.name}</DialogTitle>
          <DialogDescription className="text-xs">
            {saved
              ? "Saved with the release. Edit them, or redraft from the work that's done now."
              : "Drafted from the work that's done. They're saved when you mark the release released, or when you save them here."}
          </DialogDescription>
        </DialogHeader>
        <div className="px-6 py-4">
          <Textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            readOnly={!canManage}
            rows={16}
            maxLength={20000}
            aria-label="Release notes"
            className="font-mono text-[13px] leading-relaxed"
          />
        </div>
        <DialogFooter className="flex-wrap gap-2 border-t bg-muted/40 px-6 py-3 sm:justify-between">
          <div className="flex gap-2">
            {canManage && (
              <Button type="button" variant="ghost" size="sm" onClick={() => setText(release.draftNotes)}>
                <WandSparklesIcon /> Redraft
              </Button>
            )}
            <Button type="button" variant="ghost" size="sm" onClick={copy}>
              <CopyIcon /> Copy
            </Button>
          </div>
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              {canManage ? "Cancel" : "Close"}
            </Button>
            {canManage && (
              <Button type="button" onClick={save} disabled={pending}>
                {pending && <Loader2Icon className="animate-spin" />}
                Save notes
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
