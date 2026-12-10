"use client";

import { useMemo, useState, useTransition } from "react";
import { formatDistanceToNowStrict } from "date-fns";
import { toast } from "sonner";
import {
  BadgeCheckIcon,
  LockOpenIcon,
  LogOutIcon,
  MailIcon,
  MoreHorizontalIcon,
  SearchIcon,
  ShieldIcon,
  ShieldOffIcon,
  Trash2Icon,
  UserCheckIcon,
  UserXIcon,
  UsersIcon,
} from "lucide-react";
import type { AdminUserRow } from "@/lib/admin-data";
import { adminUserAction, resendInvite, updateUser } from "@/app/actions/admin";
import type { ActionResult } from "@/app/actions/work";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { EmptyState } from "@/components/page-header";
import { cn } from "@/lib/utils";

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");

type Filter = "all" | "admins" | "pending" | "disabled";

export function UsersTable({ users, currentUserId }: { users: AdminUserRow[]; currentUserId: string }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [deleting, setDeleting] = useState<AdminUserRow | null>(null);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return users.filter((u) => {
      if (q && !u.name.toLowerCase().includes(q) && !u.email.toLowerCase().includes(q)) return false;
      if (filter === "admins") return u.role === "admin";
      if (filter === "pending") return !u.emailVerified || !u.hasPassword;
      if (filter === "disabled") return u.status === "disabled";
      return true;
    });
  }, [users, query, filter]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-xs">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name or email"
            aria-label="Search users"
            className="pl-9"
          />
        </div>
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={filter}
          onValueChange={(v) => v && setFilter(v as Filter)}
          aria-label="Filter users"
        >
          <ToggleGroupItem value="all">All</ToggleGroupItem>
          <ToggleGroupItem value="admins">Admins</ToggleGroupItem>
          <ToggleGroupItem value="pending">Pending</ToggleGroupItem>
          <ToggleGroupItem value="disabled">Disabled</ToggleGroupItem>
        </ToggleGroup>
      </div>

      {visible.length === 0 ? (
        <EmptyState icon={UsersIcon} title="No one matches" description="Try a different search or filter." />
      ) : (
        <div className="overflow-hidden rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="pl-4">Person</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="hidden md:table-cell">Projects</TableHead>
                <TableHead className="hidden md:table-cell">Open tasks</TableHead>
                <TableHead className="hidden lg:table-cell">Last sign-in</TableHead>
                <TableHead className="w-12 pr-4">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((u) => (
                <UserRow
                  key={u.id}
                  user={u}
                  isSelf={u.id === currentUserId}
                  onDelete={() => setDeleting(u)}
                />
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <DeleteUserDialog user={deleting} onClose={() => setDeleting(null)} />
    </div>
  );
}

function StatusBadges({ user }: { user: AdminUserRow }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {user.role === "admin" && (
        <Badge variant="secondary" className="gap-1 bg-accent text-accent-foreground">
          <ShieldIcon className="size-3" /> Admin
        </Badge>
      )}
      {user.status === "disabled" && <Badge variant="destructive">Disabled</Badge>}
      {!user.hasPassword ? (
        <Badge variant="outline">Invited</Badge>
      ) : (
        !user.emailVerified && <Badge variant="outline">Unverified</Badge>
      )}
      {user.locked && (
        <Badge variant="outline" className="border-warning/50 text-warning">
          Locked
        </Badge>
      )}
      {user.status === "active" && user.emailVerified && user.hasPassword && !user.locked && user.role !== "admin" && (
        <span className="text-xs text-muted-foreground">Active</span>
      )}
    </div>
  );
}

function UserRow({ user, isSelf, onDelete }: { user: AdminUserRow; isSelf: boolean; onDelete: () => void }) {
  const [pending, start] = useTransition();

  const run = (label: string, fn: () => Promise<ActionResult>) =>
    start(async () => {
      const res = await fn();
      if (res.ok) toast.success(label);
      else toast.error(res.error);
    });

  return (
    <TableRow className={cn(pending && "opacity-60", user.status === "disabled" && "text-muted-foreground")}>
      <TableCell className="pl-4">
        <div className="flex items-center gap-3">
          <Avatar className="size-8">
            <AvatarFallback className="bg-accent text-xs font-semibold text-accent-foreground">
              {initials(user.name)}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <p className="truncate font-medium">
              {user.name}
              {isSelf && <span className="ml-1.5 text-xs font-normal text-muted-foreground">(you)</span>}
            </p>
            <p className="truncate text-xs text-muted-foreground">{user.email}</p>
          </div>
        </div>
      </TableCell>
      <TableCell>
        <StatusBadges user={user} />
      </TableCell>
      <TableCell className="hidden tabular-nums md:table-cell">{user.projectCount}</TableCell>
      <TableCell className="hidden tabular-nums md:table-cell">{user.openTaskCount}</TableCell>
      <TableCell className="hidden text-sm text-muted-foreground lg:table-cell">
        <span suppressHydrationWarning>
          {user.lastLoginAt ? `${formatDistanceToNowStrict(new Date(user.lastLoginAt))} ago` : "Never"}
        </span>
        {user.activeSessions > 0 && (
          <span className="block text-xs">
            {user.activeSessions} active session{user.activeSessions === 1 ? "" : "s"}
          </span>
        )}
      </TableCell>
      <TableCell className="pr-4 text-right">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label={`Actions for ${user.name}`} disabled={pending}>
              <MoreHorizontalIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel className="truncate text-xs font-normal text-muted-foreground">{user.email}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {user.role === "member" ? (
              <DropdownMenuItem onSelect={() => run("Promoted to admin", () => updateUser(user.id, { role: "admin" }))}>
                <ShieldIcon /> Make admin
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem
                disabled={isSelf}
                onSelect={() => run("Changed to member", () => updateUser(user.id, { role: "member" }))}
              >
                <ShieldOffIcon /> Make member
              </DropdownMenuItem>
            )}
            {user.status === "active" ? (
              <DropdownMenuItem
                disabled={isSelf}
                onSelect={() => run("Account disabled", () => updateUser(user.id, { status: "disabled" }))}
              >
                <UserXIcon /> Disable account
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem onSelect={() => run("Account enabled", () => updateUser(user.id, { status: "active" }))}>
                <UserCheckIcon /> Enable account
              </DropdownMenuItem>
            )}
            {!user.emailVerified && (
              <DropdownMenuItem onSelect={() => run("Marked as verified", () => adminUserAction(user.id, "verify"))}>
                <BadgeCheckIcon /> Mark email verified
              </DropdownMenuItem>
            )}
            {user.locked && (
              <DropdownMenuItem onSelect={() => run("Account unlocked", () => adminUserAction(user.id, "unlock"))}>
                <LockOpenIcon /> Unlock
              </DropdownMenuItem>
            )}
            {(!user.hasPassword || !user.emailVerified) && (
              <DropdownMenuItem onSelect={() => run("Code sent", () => resendInvite(user.id))}>
                <MailIcon /> {user.hasPassword ? "Resend verification code" : "Resend invite"}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              disabled={isSelf || user.activeSessions === 0}
              onSelect={() => run("Signed out everywhere", () => adminUserAction(user.id, "logout"))}
            >
              <LogOutIcon /> Sign out everywhere
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" disabled={isSelf} onSelect={onDelete}>
              <Trash2Icon /> Delete user
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </TableCell>
    </TableRow>
  );
}

function DeleteUserDialog({ user, onClose }: { user: AdminUserRow | null; onClose: () => void }) {
  const [typed, setTyped] = useState("");
  const [pending, start] = useTransition();
  const matches = !!user && typed.trim().toLowerCase() === user.email.toLowerCase();

  return (
    <AlertDialog
      open={!!user}
      onOpenChange={(o) => {
        if (!o) {
          setTyped("");
          onClose();
        }
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {user?.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            This permanently removes the account and signs them out everywhere. Tasks they created stay, but lose
            their creator and assignee. This can&apos;t be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="space-y-2">
          <label htmlFor="confirm-delete-email" className="text-sm">
            Type <span className="font-mono font-medium">{user?.email}</span> to confirm
          </label>
          <Input
            id="confirm-delete-email"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
            spellCheck={false}
          />
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={!matches || pending}
            onClick={(e) => {
              e.preventDefault();
              if (!user || !matches) return;
              start(async () => {
                const res = await adminUserAction(user.id, "delete");
                if (res.ok) {
                  toast.success(`${user.name} was deleted`);
                  setTyped("");
                  onClose();
                } else toast.error(res.error);
              });
            }}
          >
            {pending ? "Deleting…" : "Delete user"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
