import { CheckCircle2Icon, CircleAlertIcon, DatabaseIcon, MailIcon, ShieldCheckIcon } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";

type Env = {
  database: "neon" | "pglite";
  email: "resend" | "console";
  encryptionKeyFromEnv: boolean;
  authSecretFromEnv: boolean;
  production: boolean;
  appUrlSet: boolean;
};

const CONTROLS = [
  { title: "Argon2id password hashing", detail: "Memory-hard (19 MiB, t=2), per-password salt." },
  { title: "AES-256-GCM encryption at rest", detail: "Task, project and check-in text; each field bound to its row with AAD." },
  {
    title: "Hashed one-time codes",
    detail: "HMAC-SHA-256, 6 digits, 10-minute expiry, 5 attempts, rate-limited sending.",
  },
  {
    title: "Hashed session tokens",
    detail: "256-bit tokens stored as SHA-256; HttpOnly, SameSite=Lax cookies with the __Host- prefix in production.",
  },
  { title: "Account lockout", detail: "15-minute lock after 5 failed sign-ins." },
  {
    title: "Post-quantum TLS in transit",
    detail: "TLS 1.3 with hybrid X25519MLKEM768 (ML-KEM, FIPS 203) via Vercel and modern browsers.",
  },
  { title: "Strict security headers", detail: "Nonce-based CSP, HSTS preload, frame-ancestors none, nosniff, COOP/CORP." },
  { title: "Audit trail", detail: "Sign-ins, admin changes and exports are recorded with IP." },
];

function EnvRow({
  icon: Icon,
  label,
  value,
  ok,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  ok: boolean;
}) {
  return (
    <div className="flex items-start gap-3">
      <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{label}</p>
        <p className="text-xs text-muted-foreground">{value}</p>
      </div>
      {ok ? (
        <CheckCircle2Icon className="size-4 shrink-0 text-success" aria-label="OK" role="img" />
      ) : (
        <CircleAlertIcon className="size-4 shrink-0 text-warning" aria-label="Needs attention" role="img" />
      )}
    </div>
  );
}

export function SecurityPosture({ env }: { env: Env }) {
  const secretsOk = env.encryptionKeyFromEnv && env.authSecretFromEnv;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-[15px] font-semibold">
          <ShieldCheckIcon className="size-4 text-primary" aria-hidden />
          Security posture
        </CardTitle>
        <CardDescription>How this deployment protects your team&apos;s data.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="space-y-4">
          <EnvRow
            icon={DatabaseIcon}
            label="Database"
            value={env.database === "neon" ? "Neon Postgres (TLS)" : "Local PGlite (development only)"}
            ok={env.database === "neon" || !env.production}
          />
          <EnvRow
            icon={MailIcon}
            label="Email delivery"
            value={env.email === "resend" ? "Resend" : "Console mode: codes are printed to the server log"}
            ok={env.email === "resend"}
          />
          <EnvRow
            icon={ShieldCheckIcon}
            label="Secrets"
            value={
              secretsOk
                ? "Encryption key and auth secret provided by the environment"
                : "Using auto-generated development secrets. Set DATA_ENCRYPTION_KEY and AUTH_SECRET"
            }
            ok={secretsOk}
          />
        </div>
        <Separator />
        <ul className="space-y-3">
          {CONTROLS.map((c) => (
            <li key={c.title} className="flex gap-3">
              <CheckCircle2Icon className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
              <div>
                <p className="text-sm font-medium">{c.title}</p>
                <p className="text-xs leading-relaxed text-muted-foreground">{c.detail}</p>
              </div>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
