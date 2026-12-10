"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  DownloadIcon,
  FileArchiveIcon,
  FileCodeIcon,
  FileIcon,
  FileImageIcon,
  FileMusicIcon,
  FileSpreadsheetIcon,
  FileTextIcon,
  FileVideoIcon,
  Loader2Icon,
  PresentationIcon,
  Trash2Icon,
  UploadIcon,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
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
import { deleteAttachment, listAttachments, uploadAttachment, type AttachmentView } from "@/app/actions/attachments";
import { TimeAgo, useNow } from "@/components/mentions/people";
import { cn } from "@/lib/utils";
import type { TaskSectionProps } from "../types";
import { TaskSection } from "../task-section";
import { announceTaskActivity } from "./activity";

const MAX_BYTES = 4 * 1024 * 1024;

type Item = AttachmentView & { uploading?: boolean };

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

const EXT_KIND: [RegExp, LucideIcon, string][] = [
  [/\.(png|jpe?g|gif|webp|svg|bmp|heic|avif|tiff?)$/i, FileImageIcon, "text-sky-600 bg-sky-500/10 dark:text-sky-300"],
  [/\.(pdf)$/i, FileTextIcon, "text-rose-600 bg-rose-500/10 dark:text-rose-300"],
  [/\.(xlsx?|csv|tsv|numbers|ods)$/i, FileSpreadsheetIcon, "text-emerald-600 bg-emerald-500/10 dark:text-emerald-300"],
  [/\.(pptx?|key|odp)$/i, PresentationIcon, "text-orange-600 bg-orange-500/10 dark:text-orange-300"],
  [/\.(docx?|rtf|odt|txt|md|pages)$/i, FileTextIcon, "text-indigo-600 bg-indigo-500/10 dark:text-indigo-300"],
  [/\.(zip|rar|7z|tar|gz|tgz|bz2)$/i, FileArchiveIcon, "text-amber-700 bg-amber-500/15 dark:text-amber-300"],
  [/\.(mp4|mov|webm|mkv|avi)$/i, FileVideoIcon, "text-violet-600 bg-violet-500/10 dark:text-violet-300"],
  [/\.(mp3|wav|m4a|ogg|flac|aac)$/i, FileMusicIcon, "text-teal-600 bg-teal-500/10 dark:text-teal-300"],
  [/\.(json|xml|ya?ml|js|ts|tsx|jsx|py|rb|go|sql|html|css|sh)$/i, FileCodeIcon, "text-slate-600 bg-slate-500/10 dark:text-slate-300"],
];

function fileKind(name: string, type: string): { icon: LucideIcon; tone: string } {
  for (const [re, icon, tone] of EXT_KIND) if (re.test(name)) return { icon, tone };
  if (type.startsWith("image/")) return { icon: FileImageIcon, tone: EXT_KIND[0][2] };
  if (type.startsWith("video/")) return { icon: FileVideoIcon, tone: EXT_KIND[6][2] };
  if (type.startsWith("audio/")) return { icon: FileMusicIcon, tone: EXT_KIND[7][2] };
  if (type.startsWith("text/")) return { icon: FileTextIcon, tone: EXT_KIND[4][2] };
  return { icon: FileIcon, tone: "text-muted-foreground bg-muted" };
}

export function AttachmentsSection({ taskId }: TaskSectionProps) {
  const now = useNow();
  const inputRef = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<{ status: "loading" } | { status: "error"; error: string } | { status: "ready" }>({
    status: "loading",
  });
  const [items, setItems] = useState<Item[]>([]);
  const [dragging, setDragging] = useState(false);
  const [deleting, setDeleting] = useState<Item | null>(null);
  const dragDepth = useRef(0);

  useEffect(() => {
    let cancelled = false;
    listAttachments(taskId)
      .then((res) => {
        if (cancelled) return;
        if (!res.ok) return setState({ status: "error", error: res.error });
        setItems(res.items);
        setState({ status: "ready" });
      })
      .catch(() => !cancelled && setState({ status: "error", error: "Couldn't load the attachments." }));
    return () => {
      cancelled = true;
    };
  }, [taskId]);

  async function uploadOne(file: File): Promise<void> {
    if (file.size === 0) {
      toast.error(`${file.name} is empty.`);
      return;
    }
    if (file.size > MAX_BYTES) {
      toast.error(`${file.name} is ${formatBytes(file.size)}. Files can be up to 4 MB.`);
      return;
    }
    const tempId = `tmp-${crypto.randomUUID()}`;
    const temp: Item = {
      id: tempId,
      filename: file.name,
      contentType: file.type,
      size: file.size,
      uploaderId: null,
      uploaderName: "You",
      createdAt: new Date(),
      canDelete: false,
      uploading: true,
    };
    setItems((xs) => [...xs, temp]);
    const form = new FormData();
    form.set("taskId", taskId);
    form.set("file", file);
    try {
      const res = await uploadAttachment(form);
      if (!res.ok) throw new Error(res.error);
      setItems((xs) => xs.map((x) => (x.id === tempId ? res.item : x)));
      announceTaskActivity(taskId);
    } catch (err) {
      setItems((xs) => xs.filter((x) => x.id !== tempId));
      // A rejected request body (e.g. over the server's upload limit) throws without a message we can show.
      const msg = err instanceof Error && err.message && !/unexpected|failed to fetch|body/i.test(err.message) ? err.message : null;
      toast.error(msg ?? `Couldn't upload ${file.name}.`);
    }
  }

  function upload(files: FileList | File[] | null) {
    const list = Array.from(files ?? []);
    if (!list.length) return;
    // Sequential: keeps request sizes bounded and order predictable.
    void list.reduce<Promise<void>>((p, f) => p.then(() => uploadOne(f)), Promise.resolve());
  }

  async function remove(item: Item) {
    const index = items.findIndex((x) => x.id === item.id);
    setItems((xs) => xs.filter((x) => x.id !== item.id));
    try {
      const res = await deleteAttachment(item.id);
      if (!res.ok) throw new Error(res.error);
      toast.success(`${item.filename} removed`);
      announceTaskActivity(taskId);
    } catch (err) {
      setItems((xs) => {
        const next = [...xs];
        next.splice(Math.min(index, next.length), 0, item);
        return next;
      });
      toast.error(err instanceof Error && err.message ? err.message : "Couldn't remove the file.");
    }
  }

  const ready = state.status === "ready";
  const dropProps = ready
    ? {
        onDragEnter: (e: React.DragEvent) => {
          if (!e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          dragDepth.current += 1;
          setDragging(true);
        },
        onDragOver: (e: React.DragEvent) => {
          if (e.dataTransfer.types.includes("Files")) e.preventDefault();
        },
        onDragLeave: () => {
          dragDepth.current = Math.max(0, dragDepth.current - 1);
          if (!dragDepth.current) setDragging(false);
        },
        onDrop: (e: React.DragEvent) => {
          e.preventDefault();
          dragDepth.current = 0;
          setDragging(false);
          upload(e.dataTransfer.files);
        },
      }
    : {};

  return (
    <TaskSection
      title={items.length ? `Attachments · ${items.length}` : "Attachments"}
      actions={
        ready && items.length > 0 ? (
          <Button variant="ghost" size="xs" className="text-muted-foreground" onClick={() => inputRef.current?.click()}>
            <UploadIcon /> Upload
          </Button>
        ) : null
      }
    >
      <input
        ref={inputRef}
        type="file"
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          upload(e.target.files);
          e.target.value = "";
        }}
      />
      <div {...dropProps} className="relative">
        {state.status === "loading" ? (
          <Skeleton className="h-11 w-full" />
        ) : state.status === "error" ? (
          <p className="text-sm text-muted-foreground">{state.error}</p>
        ) : items.length === 0 ? (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className={cn(
              "flex w-full items-center justify-center gap-2 rounded-md border border-dashed px-3 py-3 text-sm text-muted-foreground transition-colors outline-none hover:border-primary/40 hover:bg-muted/40 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50",
              dragging && "border-primary bg-primary/5 text-primary",
            )}
          >
            <UploadIcon className="size-4" aria-hidden />
            <span>
              Drop files here or <span className="font-medium text-primary">browse</span>
              <span className="text-muted-foreground/80"> · up to 4 MB</span>
            </span>
          </button>
        ) : (
          <ul className={cn("divide-y rounded-md border", dragging && "border-primary")} aria-label="Attachments">
            {items.map((a) => {
              const { icon: Icon, tone } = fileKind(a.filename, a.contentType);
              return (
                <li key={a.id} className={cn("group/file flex items-center gap-2.5 px-2.5 py-2", a.uploading && "opacity-70")}>
                  <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-md", tone)} aria-hidden>
                    {a.uploading ? <Loader2Icon className="size-4 animate-spin" /> : <Icon className="size-4" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    {a.uploading ? (
                      <p className="truncate text-sm font-medium">{a.filename}</p>
                    ) : (
                      <a
                        href={`/api/attachments/${a.id}`}
                        download={a.filename}
                        className="block truncate rounded-sm text-sm font-medium outline-none hover:text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring/50"
                        title={a.filename}
                      >
                        {a.filename}
                      </a>
                    )}
                    <p className="truncate text-xs text-muted-foreground">
                      {formatBytes(a.size)}
                      <span aria-hidden> · </span>
                      {a.uploading ? (
                        "Uploading…"
                      ) : (
                        <>
                          {a.uploaderName}
                          <span aria-hidden> · </span>
                          <TimeAgo date={a.createdAt} now={now} />
                        </>
                      )}
                    </p>
                  </div>
                  {!a.uploading && (
                    <div className="flex shrink-0 gap-0.5 opacity-0 transition-opacity group-hover/file:opacity-100 group-focus-within/file:opacity-100 [@media(hover:none)]:opacity-100">
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button variant="ghost" size="icon-xs" className="text-muted-foreground" asChild>
                            <a href={`/api/attachments/${a.id}`} download={a.filename} aria-label={`Download ${a.filename}`}>
                              <DownloadIcon />
                            </a>
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>Download</TooltipContent>
                      </Tooltip>
                      {a.canDelete && (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon-xs"
                              className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                              aria-label={`Delete ${a.filename}`}
                              onClick={() => setDeleting(a)}
                            >
                              <Trash2Icon />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent>Delete</TooltipContent>
                        </Tooltip>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {dragging && items.length > 0 && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-md border-2 border-dashed border-primary bg-background/85 text-sm font-medium text-primary">
            Drop to upload
          </div>
        )}
      </div>

      <AlertDialog open={Boolean(deleting)} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this file?</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="font-medium break-all text-foreground">{deleting?.filename}</span> is removed for everyone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (deleting) void remove(deleting);
                setDeleting(null);
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </TaskSection>
  );
}
