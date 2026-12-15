"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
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
import { adminRevokeApiToken } from "@/app/actions/api-tokens";
import type { AdminTokenView } from "@/lib/api/tokens";
import { scopeLabel, When } from "./format";

/** Admin → API & webhooks: every personal API token in the workspace, with Revoke. */
export function AdminTokens({ initial }: { initial: AdminTokenView[] }) {
  const [tokens, setTokens] = useState(initial);
  const [revoking, setRevoking] = useState<AdminTokenView | null>(null);
  const [pending, start] = useTransition();

  function revoke() {
    const t = revoking;
    if (!t) return;
    start(async () => {
      const res = await adminRevokeApiToken(t.id);
      if (!res.ok) return void toast.error(res.error);
      setTokens((list) => list.filter((x) => x.id !== t.id));
      setRevoking(null);
      toast.success("Token revoked");
    });
  }

  return (
    <Card className="gap-0 py-0">
      <CardHeader className="border-b px-4 py-5 sm:px-6">
        <CardTitle>API tokens</CardTitle>
        <CardDescription>
          Personal tokens people created in Settings. Each acts as its owner, with that person&apos;s access.
        </CardDescription>
      </CardHeader>
      <CardContent className="p-0">
        {tokens.length === 0 ? (
          <p className="px-6 py-8 text-center text-sm text-muted-foreground">Nobody has created an API token yet.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4 sm:pl-6">Token</TableHead>
                <TableHead>Owner</TableHead>
                <TableHead>Access</TableHead>
                <TableHead>Last used</TableHead>
                <TableHead>Expires</TableHead>
                <TableHead className="pr-4 text-right sm:pr-6">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tokens.map((t) => (
                <TableRow key={t.id}>
                  <TableCell className="pl-4 sm:pl-6">
                    <div className="font-medium">{t.name}</div>
                    <div className="font-mono text-xs text-muted-foreground">{t.prefix}_…</div>
                  </TableCell>
                  <TableCell>
                    <div>{t.userName}</div>
                    <div className="text-xs text-muted-foreground">{t.userEmail}</div>
                  </TableCell>
                  <TableCell>
                    <Badge variant="secondary">{scopeLabel(t.scopes)}</Badge>
                  </TableCell>
                  <TableCell className="text-xs whitespace-nowrap text-muted-foreground">
                    {t.lastUsedAt ? <When iso={t.lastUsedAt} time /> : "Never"}
                  </TableCell>
                  <TableCell className="text-xs whitespace-nowrap">
                    {t.expired ? (
                      <Badge variant="destructive">Expired</Badge>
                    ) : t.expiresAt ? (
                      <span className="text-muted-foreground">
                        <When iso={t.expiresAt} />
                      </span>
                    ) : (
                      <span className="text-muted-foreground">Never</span>
                    )}
                  </TableCell>
                  <TableCell className="pr-4 text-right sm:pr-6">
                    <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setRevoking(t)}>
                      Revoke
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
      <AlertDialog open={!!revoking} onOpenChange={(o) => !o && !pending && setRevoking(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Revoke {revoking?.userName}&apos;s token “{revoking?.name}”?</AlertDialogTitle>
            <AlertDialogDescription>Anything using it stops working right away. This can&apos;t be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={pending}
              onClick={(e) => {
                e.preventDefault();
                revoke();
              }}
            >
              {pending ? "Revoking…" : "Revoke token"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
