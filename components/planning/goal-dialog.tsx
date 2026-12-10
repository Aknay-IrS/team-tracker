"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { CheckIcon, Loader2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { DatePicker } from "@/components/projects/date-picker";
import { saveGoal } from "@/app/actions/goals";
import { COLOR_CLASSES, PROJECT_COLORS, type ProjectColor } from "@/lib/constants";
import type { GoalView } from "@/lib/planning";
import { cn } from "@/lib/utils";

export function GoalDialog({
  projectId,
  goal,
  children,
  open: openProp,
  onOpenChange,
}: {
  projectId: string;
  goal?: GoalView;
  children?: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [openState, setOpenState] = useState(false);
  const open = openProp ?? openState;
  const setOpen = (o: boolean) => {
    setOpenState(o);
    onOpenChange?.(o);
  };
  const [pending, start] = useTransition();
  const initial = () => ({
    name: goal?.name ?? "",
    description: goal?.description ?? "",
    color: (goal?.color ?? "indigo") as ProjectColor,
    targetDate: goal?.targetDate ?? "",
  });
  const [form, setForm] = useState(initial);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    start(async () => {
      const res = await saveGoal({
        id: goal?.id,
        projectId,
        name: form.name,
        description: form.description || undefined,
        color: form.color,
        targetDate: form.targetDate,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(goal ? "Goal updated" : "Goal created");
      setOpen(false);
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setForm(initial());
      }}
    >
      {children && <DialogTrigger asChild>{children}</DialogTrigger>}
      <DialogContent className="gap-0 p-0 sm:max-w-md">
        <form onSubmit={submit}>
          <DialogHeader className="gap-1 border-b px-6 pt-5 pb-4">
            <DialogTitle className="text-lg font-semibold tracking-tight">{goal ? "Edit goal" : "New goal"}</DialogTitle>
            <DialogDescription className="text-xs">An outcome the team is working towards. Encrypted at rest.</DialogDescription>
          </DialogHeader>
          <div className="space-y-5 px-6 py-5">
            <div className="space-y-2">
              <Label htmlFor="g-name">Name</Label>
              <Input
                id="g-name"
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="Launch the new pricing page"
                maxLength={120}
                required
                autoFocus
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="g-desc">
                Description <span className="font-normal text-muted-foreground">(optional)</span>
              </Label>
              <Textarea
                id="g-desc"
                value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                placeholder="Why it matters, how we'll know it's done"
                maxLength={2000}
                rows={3}
              />
            </div>
            <div className="space-y-2">
              <Label id="g-color">Colour</Label>
              <div className="flex flex-wrap gap-2.5" role="radiogroup" aria-labelledby="g-color">
                {PROJECT_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    role="radio"
                    aria-checked={form.color === c}
                    aria-label={c}
                    title={c}
                    onClick={() => setForm((f) => ({ ...f, color: c }))}
                    className={cn(
                      "grid size-6 place-items-center rounded-full ring-offset-2 ring-offset-popover transition-shadow outline-none hover:ring-2 hover:ring-foreground/15 focus-visible:ring-2 focus-visible:ring-ring",
                      COLOR_CLASSES[c].dot,
                      form.color === c && "ring-2 ring-foreground/60 hover:ring-foreground/60",
                    )}
                  >
                    {form.color === c && <CheckIcon className="size-3.5 text-white" strokeWidth={3} aria-hidden />}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="g-target">
                Target date <span className="font-normal text-muted-foreground">(optional)</span>
              </Label>
              <DatePicker id="g-target" value={form.targetDate} onChange={(v) => setForm((f) => ({ ...f, targetDate: v }))} placeholder="Not set" />
            </div>
          </div>
          <DialogFooter className="gap-2 border-t bg-muted/40 px-6 py-3">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending || !form.name.trim()}>
              {pending && <Loader2Icon className="animate-spin" />}
              {goal ? "Save changes" : "Create goal"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
