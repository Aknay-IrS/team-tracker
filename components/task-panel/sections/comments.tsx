"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { Loader2Icon, PencilIcon, SendHorizontalIcon, Trash2Icon } from "lucide-react";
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
import {
  addComment,
  deleteComment,
  editComment,
  listComments,
  type CommentView,
  type MentionablePerson,
} from "@/app/actions/comments";
import { plainText, toEditor, toStorage, type MentionPerson } from "@/components/mentions/format";
import { MentionTextarea } from "@/components/mentions/mention-textarea";
import { absoluteTime, PersonAvatar, RichBody, TimeAgo, useNow } from "@/components/mentions/people";
import { cn } from "@/lib/utils";
import type { TaskSectionProps } from "../types";
import { TaskSection } from "../task-section";
import { announceTaskActivity } from "./activity";

const MAX = 5000;

type Me = { id: string; name: string; isAdmin: boolean };
type Item = CommentView & { pending?: boolean };

const noop = () => () => {};
function useIsMac() {
  return useSyncExternalStore(
    noop,
    () => /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent),
    () => false,
  );
}

export function CommentsSection({ taskId }: TaskSectionProps) {
  const [state, setState] = useState<
    { status: "loading" } | { status: "error"; error: string } | { status: "ready"; me: Me; people: MentionablePerson[] }
  >({ status: "loading" });
  const [comments, setComments] = useState<Item[]>([]);
  const [deleting, setDeleting] = useState<Item | null>(null);
  const now = useNow();

  useEffect(() => {
    let cancelled = false;
    listComments(taskId)
      .then((res) => {
        if (cancelled) return;
        if (!res.ok) return setState({ status: "error", error: res.error });
        setComments(res.comments);
        setState({ status: "ready", me: res.me, people: res.people });
      })
      .catch(() => !cancelled && setState({ status: "error", error: "Couldn't load the comments." }));
    return () => {
      cancelled = true;
    };
  }, [taskId]);

  const names = useMemo(
    () => (state.status === "ready" ? Object.fromEntries(state.people.map((p) => [p.id, p.name])) : {}),
    [state],
  );

  async function post(body: string): Promise<boolean> {
    if (state.status !== "ready") return false;
    const tempId = `tmp-${crypto.randomUUID()}`;
    const temp: Item = {
      id: tempId,
      authorId: state.me.id,
      authorName: state.me.name,
      body,
      createdAt: new Date(),
      editedAt: null,
      canEdit: false,
      canDelete: false,
      pending: true,
    };
    setComments((c) => [...c, temp]);
    try {
      const res = await addComment(taskId, body);
      if (!res.ok) throw new Error(res.error);
      setComments((c) => c.map((x) => (x.id === tempId ? res.comment : x)));
      announceTaskActivity(taskId);
      return true;
    } catch (err) {
      setComments((c) => c.filter((x) => x.id !== tempId));
      toast.error(err instanceof Error && err.message ? err.message : "Couldn't post the comment.");
      return false;
    }
  }

  async function save(item: Item, body: string): Promise<boolean> {
    const prev = item;
    setComments((c) => c.map((x) => (x.id === item.id ? { ...x, body, editedAt: new Date(), pending: true } : x)));
    try {
      const res = await editComment(item.id, body);
      if (!res.ok) throw new Error(res.error);
      setComments((c) => c.map((x) => (x.id === item.id ? res.comment : x)));
      return true;
    } catch (err) {
      setComments((c) => c.map((x) => (x.id === item.id ? prev : x)));
      toast.error(err instanceof Error && err.message ? err.message : "Couldn't save the comment.");
      return false;
    }
  }

  async function remove(item: Item) {
    const index = comments.findIndex((x) => x.id === item.id);
    setComments((c) => c.filter((x) => x.id !== item.id));
    try {
      const res = await deleteComment(item.id);
      if (!res.ok) throw new Error(res.error);
      toast.success("Comment deleted");
    } catch (err) {
      setComments((c) => {
        const next = [...c];
        next.splice(Math.min(index, next.length), 0, item);
        return next;
      });
      toast.error(err instanceof Error && err.message ? err.message : "Couldn't delete the comment.");
    }
  }

  const count = comments.length;

  return (
    <TaskSection title={count ? `Comments · ${count}` : "Comments"}>
      {state.status === "loading" ? (
        <div className="space-y-3" aria-busy="true" aria-label="Loading comments">
          <div className="flex gap-2.5">
            <Skeleton className="size-7 rounded-full" />
            <div className="flex-1 space-y-1.5">
              <Skeleton className="h-3.5 w-1/3" />
              <Skeleton className="h-3.5 w-4/5" />
            </div>
          </div>
          <Skeleton className="h-20 w-full" />
        </div>
      ) : state.status === "error" ? (
        <p className="text-sm text-muted-foreground">{state.error}</p>
      ) : (
        <div className="space-y-4">
          {comments.length > 0 && (
            <ul className="space-y-1" aria-label="Comments">
              {comments.map((c) => (
                <CommentRow
                  key={c.id}
                  item={c}
                  me={state.me}
                  people={state.people}
                  names={names}
                  now={now}
                  onSave={(body) => save(c, body)}
                  onDelete={() => setDeleting(c)}
                />
              ))}
            </ul>
          )}
          <Composer me={state.me} people={state.people} onPost={post} empty={comments.length === 0} />
        </div>
      )}

      <AlertDialog open={Boolean(deleting)} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this comment?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleting && deleting.authorId !== (state.status === "ready" ? state.me.id : "")
                ? `This removes ${deleting.authorName}'s comment for everyone. It can't be undone.`
                : "It's removed for everyone and can't be undone."}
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

/* ─── Composer ─────────────────────────────────────────────────────────── */

function Composer({
  me,
  people,
  onPost,
  empty,
}: {
  me: Me;
  people: MentionablePerson[];
  onPost: (body: string) => Promise<boolean>;
  empty: boolean;
}) {
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<MentionPerson[]>([]);
  const [focused, setFocused] = useState(false);
  const [busy, setBusy] = useState(false);
  const isMac = useIsMac();
  const body = toStorage(text, picked);
  const length = plainText(body).trim().length;
  const tooLong = plainText(body).length > MAX;

  async function submit() {
    if (!length || tooLong || busy) return;
    const snapshot = { text, picked };
    setText("");
    setPicked([]);
    setBusy(true);
    const ok = await onPost(body.trim());
    setBusy(false);
    if (!ok) {
      setText(snapshot.text);
      setPicked(snapshot.picked);
    }
  }

  const expanded = focused || text.length > 0;

  return (
    <div className="flex gap-2.5">
      <PersonAvatar name={me.name} className="mt-0.5 size-7" />
      <div className="min-w-0 flex-1 space-y-2">
        <label htmlFor="comment-composer" className="sr-only">
          Add a comment
        </label>
        <MentionTextarea
          id="comment-composer"
          value={text}
          onChange={setText}
          picked={picked}
          onPickedChange={setPicked}
          people={people}
          meId={me.id}
          onSubmit={submit}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder={empty ? "Start the conversation… type @ to mention someone" : "Add a comment… type @ to mention"}
          aria-invalid={tooLong || undefined}
          rows={expanded ? 3 : 1}
          className={cn("min-h-9 transition-[min-height]", expanded && "min-h-20")}
        />
        {expanded && (
          <div className="flex items-center justify-between gap-2">
            <p className={cn("text-xs text-muted-foreground", tooLong && "text-destructive")}>
              {tooLong ? (
                `${plainText(body).length - MAX} characters over the limit`
              ) : (
                <>
                  <kbd className="font-sans">{isMac ? "⌘" : "Ctrl"}</kbd>+<kbd className="font-sans">Enter</kbd> to send
                  <span className="max-sm:hidden"> · @ to mention</span>
                </>
              )}
            </p>
            <Button
              size="sm"
              onMouseDown={(e) => e.preventDefault()}
              onClick={submit}
              disabled={!length || tooLong || busy}
              className="h-7 px-2.5 text-xs"
            >
              {busy ? <Loader2Icon className="size-3.5 animate-spin" /> : <SendHorizontalIcon className="size-3.5" />}
              Comment
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

/* ─── One comment ──────────────────────────────────────────────────────── */

function CommentRow({
  item,
  me,
  people,
  names,
  now,
  onSave,
  onDelete,
}: {
  item: Item;
  me: Me;
  people: MentionablePerson[];
  names: Record<string, string>;
  now: number;
  onSave: (body: string) => Promise<boolean>;
  onDelete: () => void;
}) {
  const [editing, setEditing] = useState<{ text: string; picked: MentionPerson[] } | null>(null);
  const isMac = useIsMac();

  const draft = editing ? toStorage(editing.text, editing.picked) : "";
  const tooLong = editing ? plainText(draft).length > MAX : false;
  const empty = editing ? !plainText(draft).trim() : false;

  async function commit() {
    if (!editing || tooLong || empty) return;
    const next = draft.trim();
    setEditing(null);
    if (next !== item.body) await onSave(next);
  }

  return (
    <li
      className={cn(
        "group/comment -mx-2 flex gap-2.5 rounded-md px-2 py-2 transition-colors hover:bg-muted/40 focus-within:bg-muted/40",
        item.pending && "opacity-60",
      )}
      aria-busy={item.pending || undefined}
    >
      <PersonAvatar name={item.authorName} className="mt-0.5 size-7" />
      <div className="min-w-0 flex-1">
        <div className="flex min-h-6 items-center gap-1.5 text-xs">
          <span className="truncate text-sm font-medium">{item.authorName}</span>
          <TimeAgo date={item.createdAt} now={now} className="shrink-0 text-muted-foreground" />
          {item.editedAt && (
            <Tooltip>
              <TooltipTrigger asChild>
                <span tabIndex={0} className="shrink-0 rounded-sm text-muted-foreground/80 outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
                  (edited)
                </span>
              </TooltipTrigger>
              <TooltipContent>Edited {absoluteTime(item.editedAt)}</TooltipContent>
            </Tooltip>
          )}
          {!editing && !item.pending && (item.canEdit || item.canDelete) && (
            <span className="ml-auto flex shrink-0 gap-0.5 opacity-0 transition-opacity group-hover/comment:opacity-100 group-focus-within/comment:opacity-100 [@media(hover:none)]:opacity-100">
              {item.canEdit && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      className="text-muted-foreground"
                      aria-label="Edit comment"
                      onClick={() => setEditing(toEditor(item.body))}
                    >
                      <PencilIcon />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Edit</TooltipContent>
                </Tooltip>
              )}
              {item.canDelete && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      aria-label="Delete comment"
                      onClick={onDelete}
                    >
                      <Trash2Icon />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Delete</TooltipContent>
                </Tooltip>
              )}
            </span>
          )}
        </div>

        {editing ? (
          <div className="mt-1.5 space-y-2">
            <label htmlFor={`edit-${item.id}`} className="sr-only">
              Edit comment
            </label>
            <MentionTextarea
              id={`edit-${item.id}`}
              autoFocus
              value={editing.text}
              onChange={(text) => setEditing((e) => (e ? { ...e, text } : e))}
              picked={editing.picked}
              onPickedChange={(picked) => setEditing((e) => (e ? { ...e, picked } : e))}
              people={people}
              meId={me.id}
              onSubmit={commit}
              onCancel={() => setEditing(null)}
              onFocus={(e) => {
                const end = e.currentTarget.value.length;
                e.currentTarget.setSelectionRange(end, end);
              }}
              aria-invalid={tooLong || undefined}
              rows={3}
              className="min-h-20 bg-background"
            />
            <div className="flex items-center justify-between gap-2">
              <p className={cn("text-xs text-muted-foreground", tooLong && "text-destructive")}>
                {tooLong
                  ? `${plainText(draft).length - MAX} characters over the limit`
                  : `${isMac ? "⌘" : "Ctrl"}+Enter to save · Esc to cancel`}
              </p>
              <div className="flex gap-1.5">
                <Button variant="ghost" size="sm" className="h-7 px-2.5 text-xs" onClick={() => setEditing(null)}>
                  Cancel
                </Button>
                <Button size="sm" className="h-7 px-2.5 text-xs" onClick={commit} disabled={tooLong || empty}>
                  Save
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <RichBody body={item.body} names={names} meId={me.id} className="mt-0.5 text-foreground/90" />
        )}
      </div>
    </li>
  );
}
