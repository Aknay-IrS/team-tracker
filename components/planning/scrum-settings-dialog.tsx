"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Loader2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { saveScrumSettings } from "@/app/actions/scrum";

const NONE = "__none";

export type ScrumSettingsView = {
  productGoal: string | null;
  dod: { key: string; text: string }[];
  productOwnerId: string | null;
  scrumMasterId: string | null;
};

export function ScrumSettingsDialog({
  projectId,
  settings,
  members,
  children,
}: {
  projectId: string;
  settings: ScrumSettingsView;
  members: { id: string; name: string }[];
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const initial = () => ({
    productGoal: settings.productGoal ?? "",
    dod: settings.dod.map((d) => d.text).join("\n"),
    po: settings.productOwnerId ?? NONE,
    sm: settings.scrumMasterId ?? NONE,
  });
  const [form, setForm] = useState(initial);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    start(async () => {
      const res = await saveScrumSettings({
        projectId,
        productGoal: form.productGoal,
        definitionOfDone: form.dod,
        productOwnerId: form.po === NONE ? null : form.po,
        scrumMasterId: form.sm === NONE ? null : form.sm,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Scrum settings saved");
      setOpen(false);
    });
  }

  const person = (id: string, label: string, value: string, set: (v: string) => void, hint: string) => (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Select value={value} onValueChange={set}>
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>Not set</SelectItem>
          {members.map((m) => (
            <SelectItem key={m.id} value={m.id}>
              {m.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <p className="text-xs text-muted-foreground">{hint}</p>
    </div>
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setForm(initial());
      }}
    >
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] gap-0 overflow-y-auto p-0 sm:max-w-lg">
        <form onSubmit={submit}>
          <DialogHeader className="gap-1 border-b px-6 pt-5 pb-4">
            <DialogTitle className="text-lg font-semibold tracking-tight">Scrum settings</DialogTitle>
            <DialogDescription className="text-xs">Roles, the Product Goal and your Definition of Done for this project.</DialogDescription>
          </DialogHeader>
          <div className="space-y-5 px-6 py-5">
            <div className="grid gap-4 sm:grid-cols-2">
              {person("sc-po", "Product Owner", form.po, (v) => setForm((f) => ({ ...f, po: v })), "Orders the backlog and can run sprints.")}
              {person("sc-sm", "Scrum Master", form.sm, (v) => setForm((f) => ({ ...f, sm: v })), "Can plan, start and complete sprints.")}
            </div>
            <div className="space-y-2">
              <Label htmlFor="sc-goal">Product Goal</Label>
              <Textarea
                id="sc-goal"
                value={form.productGoal}
                onChange={(e) => setForm((f) => ({ ...f, productGoal: e.target.value }))}
                placeholder="The long-term objective the backlog works towards"
                maxLength={1000}
                rows={2}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="sc-dod">Definition of Done</Label>
              <Textarea
                id="sc-dod"
                value={form.dod}
                onChange={(e) => setForm((f) => ({ ...f, dod: e.target.value }))}
                placeholder={"Code reviewed\nTests pass\nDeployed to staging\nProduct Owner accepted"}
                maxLength={4000}
                rows={5}
              />
              <p className="text-xs text-muted-foreground">One item per line. Each story, task and bug gets these as a checklist in its panel.</p>
            </div>
          </div>
          <DialogFooter className="gap-2 border-t bg-muted/40 px-6 py-3">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2Icon className="animate-spin" />}
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
