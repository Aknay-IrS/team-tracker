"use client";

import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DatePicker } from "@/components/projects/date-picker";
import { getTaskFields, setTaskField, type TaskFields } from "@/app/actions/fields";
import type { FieldDef } from "@/lib/workflow";
import type { TaskSectionProps } from "../types";
import { TaskSection } from "../task-section";
import { announceTaskActivity } from "./activity";

const NONE = "__none";

/** The project's custom fields. Hidden when the project has none. */
export function FieldsSection({ taskId, canEdit }: TaskSectionProps) {
  const [data, setData] = useState<TaskFields | null>(null);
  const [version, setVersion] = useState(0);
  const [, start] = useTransition();

  useEffect(() => {
    let cancelled = false;
    getTaskFields(taskId)
      .then((res) => {
        if (!cancelled && res.ok) setData(res.data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [taskId, version]);

  if (!data?.fields.length) return null;

  function save(f: FieldDef, value: string) {
    if ((data?.values[f.id] ?? "") === value) return;
    setData((d) => (d ? { ...d, values: { ...d.values, [f.id]: value } } : d));
    start(async () => {
      const res = await setTaskField(taskId, f.id, value);
      if (!res.ok) toast.error(res.error);
      else announceTaskActivity(taskId);
      setVersion((v) => v + 1);
    });
  }

  return (
    <TaskSection title="Fields">
      <dl className="grid grid-cols-[6.5rem_1fr] items-center gap-x-3 gap-y-2.5 text-sm">
        {data.fields.map((f) => (
          <FieldRow key={f.id} field={f} value={data.values[f.id] ?? ""} canEdit={canEdit} onSave={(v) => save(f, v)} />
        ))}
      </dl>
    </TaskSection>
  );
}

function FieldRow({ field: f, value, canEdit, onSave }: { field: FieldDef; value: string; canEdit: boolean; onSave: (v: string) => void }) {
  const id = `field-${f.id}`;
  const label = (
    <dt className="text-xs font-medium text-muted-foreground">
      <label htmlFor={id}>
        {f.name}
        {f.requiredForDone && (
          <span className="text-destructive" title="Needed before Done">
            {" "}
            *
          </span>
        )}
      </label>
    </dt>
  );
  let input: React.ReactNode;
  if (f.kind === "select") {
    input = (
      <Select value={value || NONE} disabled={!canEdit} onValueChange={(v) => onSave(v === NONE ? "" : v)}>
        <SelectTrigger id={id} size="sm" className="w-56 max-w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>Not set</SelectItem>
          {f.options.map((o) => (
            <SelectItem key={o} value={o}>
              {o}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  } else if (f.kind === "checkbox") {
    input = <Checkbox id={id} checked={value === "true"} disabled={!canEdit} onCheckedChange={(v) => onSave(v === true ? "true" : "")} />;
  } else if (f.kind === "date") {
    input = <DatePicker id={id} value={value} onChange={(v) => onSave(v)} placeholder="Not set" />;
  } else {
    input = (
      <Input
        id={id}
        key={value}
        defaultValue={value}
        disabled={!canEdit}
        inputMode={f.kind === "number" ? "decimal" : undefined}
        maxLength={2000}
        placeholder="Not set"
        className="h-8 w-56 max-w-full"
        onBlur={(e) => onSave(e.target.value.trim())}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        }}
      />
    );
  }
  return (
    <>
      {label}
      <dd className="min-w-0">{input}</dd>
    </>
  );
}
