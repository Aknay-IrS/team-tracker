import { CheckCircle2Icon, Clock3Icon } from "lucide-react";
import {
  formatMinutes,
  personHasContent,
  standupPersonText,
  yesterdayByTask,
  type Standup,
  type StandupPerson,
  type YesterdayTag,
} from "@/lib/reports";
import { cn } from "@/lib/utils";
import { CopyButton } from "./copy-button";
import { TaskLine } from "./task-line";
import { GroupLabel, Initials, Lozenge } from "./bits";

function tagTone(tag: YesterdayTag) {
  if (tag.kind === "done" || tag.kind === "checkin") return "success" as const;
  if (tag.kind === "moved") return tag.to === "Blocked" ? ("danger" as const) : tag.to === "In progress" ? ("primary" as const) : ("neutral" as const);
  return "neutral" as const;
}

export function StandupCard({ person, standup }: { person: StandupPerson; standup: Standup }) {
  const y = person.yesterday;
  const yItems = yesterdayByTask(person);
  const tCount = person.today.inProgress.length + person.today.dueToday.length + person.today.routines.length;
  return (
    <article
      aria-labelledby={`p-${person.id}`}
      className={cn("flex flex-col rounded-lg border bg-card", person.blocked.length > 0 && "border-destructive/30")}
    >
      <header className="flex items-center gap-3 border-b px-4 py-3">
        <Initials name={person.name} />
        <div className="min-w-0 flex-1">
          <h3 id={`p-${person.id}`} className="flex items-center gap-2 truncate text-sm font-semibold">
            {person.name}
            {person.isViewer && <Lozenge>You</Lozenge>}
          </h3>
          <p className="flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground tabular-nums">
            <span className="inline-flex items-center gap-1">
              <CheckCircle2Icon className="size-3" aria-hidden /> {y.completed.length} done
            </span>
            {y.totalMinutes > 0 && (
              <span className="inline-flex items-center gap-1">
                <Clock3Icon className="size-3" aria-hidden /> {formatMinutes(y.totalMinutes)}
              </span>
            )}
            {person.blocked.length > 0 && <span className="text-destructive">{person.blocked.length} blocked</span>}
          </p>
        </div>
        <CopyButton
          text={standupPersonText(person, standup)}
          variant="ghost"
          size="icon-sm"
          iconOnly
          srLabel={`Copy ${person.name}'s stand-up as text`}
        />
      </header>

      <div className="grid flex-1 gap-4 p-4 sm:grid-cols-2">
        <div className="min-w-0 space-y-1.5">
          <GroupLabel count={yItems.length}>Yesterday</GroupLabel>
          {yItems.length ? (
            <ul className="space-y-1">
              {yItems.map(({ task, tags }) => (
                <TaskLine
                  key={task.id}
                  taskKey={task.key}
                  title={task.title}
                  meta={tags.map((tag) => (
                    <Lozenge key={tag.kind} tone={tagTone(tag)}>
                      {tag.kind === "moved" ? tag.to : tag.kind === "time" ? tag.label.replace(" logged", "") : tag.label}
                    </Lozenge>
                  ))}
                />
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Nothing recorded.</p>
          )}
        </div>

        <div className="min-w-0 space-y-1.5">
          <GroupLabel count={tCount}>Today</GroupLabel>
          {tCount ? (
            <ul className="space-y-1">
              {person.today.inProgress.map((t) => (
                <TaskLine
                  key={`i${t.id}`}
                  taskKey={t.key}
                  title={t.title}
                  meta={t.dueDate === standup.day ? <Lozenge tone="warning">Due today</Lozenge> : <Lozenge tone="primary">In progress</Lozenge>}
                />
              ))}
              {person.today.dueToday.map((t) => (
                <TaskLine key={`d${t.id}`} taskKey={t.key} title={t.title} meta={<Lozenge tone="warning">Due today</Lozenge>} />
              ))}
              {person.today.routines.map((t) => (
                <TaskLine key={`r${t.id}`} taskKey={t.key} title={t.title} meta={<Lozenge>Daily</Lozenge>} />
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Nothing planned.</p>
          )}
        </div>

        {person.blocked.length > 0 && (
          <div className="min-w-0 space-y-1.5 rounded-md bg-destructive/[0.04] p-3 sm:col-span-2">
            <GroupLabel count={person.blocked.length} className="text-destructive">
              Blocked
            </GroupLabel>
            <ul className="space-y-1">
              {person.blocked.map((b) => (
                <TaskLine
                  key={`b${b.task.id}`}
                  taskKey={b.task.key}
                  title={b.task.title}
                  meta={
                    <>
                      {(b.waitingOn.length > 0 || b.hiddenWaiting > 0) && (
                        <span className="max-w-44 truncate text-xs text-muted-foreground">
                          Waiting on {[...b.waitingOn, ...(b.hiddenWaiting ? [`${b.hiddenWaiting} hidden`] : [])].join(", ")}
                        </span>
                      )}
                      {b.status && <Lozenge tone="danger">Blocked</Lozenge>}
                    </>
                  }
                />
              ))}
            </ul>
          </div>
        )}
      </div>
    </article>
  );
}

export function QuietPeople({ people }: { people: StandupPerson[] }) {
  const quiet = people.filter((p) => !p.isViewer && !personHasContent(p));
  if (!quiet.length) return null;
  return (
    <p className="text-sm text-muted-foreground">
      <span className="font-medium text-foreground">No activity or plans:</span> {quiet.map((p) => p.name).join(", ")}
    </p>
  );
}
