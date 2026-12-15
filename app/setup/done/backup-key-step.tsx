"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRightIcon, KeyRoundIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";

/** Step 4: explains where the encryption key is. The key itself is never sent to the browser. */
export function BackupKeyStep({ file }: { file: string | null }) {
  const [done, setDone] = useState(false);
  const router = useRouter();
  return (
    <section className="rounded-lg border border-warning/40 bg-background p-4" aria-labelledby="key-step">
      <h2 id="key-step" className="flex items-center gap-2 text-sm font-semibold">
        <KeyRoundIcon className="size-4 text-muted-foreground" aria-hidden />
        Step 4 · Back up your encryption key
      </h2>
      <div className="mt-2 space-y-2 text-sm text-muted-foreground">
        <p>
          Task and project content is encrypted with a key called <code className="text-xs">DATA_ENCRYPTION_KEY</code>.{" "}
          <strong className="text-foreground">If the key is lost, that content can&apos;t be recovered by anyone</strong>, even from a
          database backup.
        </p>
        {file ? (
          <p>
            It was created when the app first started and saved on the server in <code className="text-xs break-all">{file}</code> (on the
            data volume). Copy that file to a safe place now, such as your password manager or secrets vault, and keep it with your
            database backups. For Docker:{" "}
            <code className="text-xs break-all">docker compose cp app:{file} ./team-tracker-secrets.env</code>
          </p>
        ) : (
          <p>
            It&apos;s set in this server&apos;s environment (for example the <code className="text-xs">.env</code> file or your hosting
            provider&apos;s settings). Make sure a copy is stored somewhere safe, such as your password manager or secrets vault.
          </p>
        )}
        <p>For security, the key is never shown in the browser.</p>
      </div>
      <div className="mt-4 flex items-start gap-2.5">
        <Checkbox id="backed-up" checked={done} onCheckedChange={(v) => setDone(v === true)} />
        <Label htmlFor="backed-up" className="text-sm leading-snug font-normal">
          I&apos;ve stored a copy of the key somewhere safe
        </Label>
      </div>
      <Button size="lg" className="mt-4 w-full" disabled={!done} onClick={() => router.push("/dashboard")}>
        Go to the dashboard <ArrowRightIcon data-icon="inline-end" />
      </Button>
      <p className="mt-2 text-center text-xs text-muted-foreground">
        <Link href="/dashboard" className="underline-offset-4 hover:underline">
          Skip for now
        </Link>
      </p>
    </section>
  );
}
