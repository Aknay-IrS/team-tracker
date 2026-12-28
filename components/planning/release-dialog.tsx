"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Loader2Icon } from "lucide-react";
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
import { saveRelease } from "@/app/actions/releases";

export type ReleaseFormValues = {
  id: string;
  name: string;
  description: string | null;
  startDate: string | null;
  releaseDate: string | null;
};

export function ReleaseDialog({
  projectId,
  release,
  suggestedName,
  children,
  open: openProp,
  onOpenChange,
}: {
  projectId: string;
  release?: ReleaseFormValues;
  suggestedName?: string;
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
    name: release?.name ?? suggestedName ?? "",
    description: release?.description ?? "",
    startDate: release?.startDate ?? "",
    releaseDate: release?.releaseDate ?? "",
  });
  const [form, setForm] = useState(initial);
  const badDates = Boolean(form.startDate && form.releaseDate && form.startDate > form.releaseDate);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    start(async () => {
      const res = await saveRelease({
        id: release?.id,
        projectId,
        name: form.name,
        description: form.description || undefined,
        startDate: form.startDate,
        releaseDate: form.releaseDate,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(release ? "Release updated" : "Release created");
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
            <DialogTitle className="text-lg font-semibold tracking-tight">{release ? "Edit release" : "New release"}</DialogTitle>
            <DialogDescription className="text-xs">
              A version you ship. Put epics, stories and bugs in it; their children come along.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-5 px-6 py-5">
            <div className="space-y-2">
              <Label htmlFor="r-name">Name</Label>
              <Input
                id="r-name"
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="v1.4"
                maxLength={80}
                required
                autoFocus
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="r-start">
                  Start <span className="font-normal text-muted-foreground">(optional)</span>
                </Label>
                <DatePicker id="r-start" value={form.startDate} onChange={(v) => setForm((f) => ({ ...f, startDate: v }))} placeholder="Not set" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="r-date">
                  Release date <span className="font-normal text-muted-foreground">(optional)</span>
                </Label>
                <DatePicker id="r-date" value={form.releaseDate} onChange={(v) => setForm((f) => ({ ...f, releaseDate: v }))} placeholder="Not set" />
              </div>
            </div>
            {badDates && <p className="text-xs text-destructive">The release date can&apos;t be before the start date.</p>}
            <div className="space-y-2">
              <Label htmlFor="r-desc">
                Description <span className="font-normal text-muted-foreground">(optional)</span>
              </Label>
              <Textarea
                id="r-desc"
                value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                placeholder="What this release is about"
                maxLength={2000}
                rows={3}
              />
            </div>
          </div>
          <DialogFooter className="gap-2 border-t bg-muted/40 px-6 py-3">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending || !form.name.trim() || badDates}>
              {pending && <Loader2Icon className="animate-spin" />}
              {release ? "Save changes" : "Create release"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
