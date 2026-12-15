# Team Tracker

Daily check-ins, weekly goals and multi-project task tracking for a small team,
with email-verified accounts, an admin console, exports in seven formats and
encryption of all work content at rest.

Built with Next.js 16, shadcn/ui (Radix + Tailwind v4), Drizzle ORM on Neon Postgres
and Resend.

## Quick start (local)

```bash
npm install
npm run dev
```

No setup needed: with no `DATABASE_URL` the app uses an embedded Postgres
(PGlite) in `./.data/pglite`, generates dev secrets in `./.data/dev-secrets.json`,
and prints verification codes to the terminal instead of emailing them.
**The first account you create becomes the admin.**

## Production (Vercel + Neon + Resend, all free tiers)

1. **Neon**: create a project at https://console.neon.tech and copy the pooled connection string.
2. **Resend**: add and verify your domain at https://resend.com/domains, then create an API key.
3. **Secrets**: generate two keys:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
   ```
4. **Vercel**: import the repo and set the environment variables from `.env.example`:
   `DATABASE_URL`, `DATA_ENCRYPTION_KEY`, `AUTH_SECRET`, `RESEND_API_KEY`, `EMAIL_FROM`, `APP_URL`, optionally `ADMIN_EMAILS`.
5. Deploy. `npm run build` applies database migrations to Neon automatically before building.

> **Back up `DATA_ENCRYPTION_KEY`.** Task and project content is encrypted with it;
> if it is lost, that content cannot be recovered.

## Self-hosting

Clients can run their own copy with their own PostgreSQL, so their data never
leaves them: `cp .env.example .env`, set `APP_URL` and `POSTGRES_PASSWORD`, then
`docker compose up -d --build` and open `/setup`. Step-by-step guides for IT teams:

- [docs/self-hosting.md](docs/self-hosting.md): Docker on your own servers or cloud (HTTPS, backups, upgrades, every setting).
- [docs/deploy-own-cloud.md](docs/deploy-own-cloud.md): your own Vercel account plus Neon or Supabase, no servers.

## Security model

| Layer | Mechanism |
|---|---|
| Passwords | Argon2id (19 MiB, t=2), 10+ chars and 3 character classes |
| Data at rest | AES-256-GCM per field, with row and column bound as AAD (titles, notes, project names, descriptions) |
| In transit | TLS 1.3 with hybrid post-quantum key exchange (X25519MLKEM768) on Vercel and modern browsers |
| Sessions | 256-bit random tokens; only SHA-256 hashes stored; `__Host-` HttpOnly, Secure, SameSite=Lax cookies; 30-day sliding expiry; revoked on password change, reset and account disable |
| Email codes | 6-digit, HMAC-SHA-256 hashed, single-use, 10-min expiry, 5 attempts per code, 5 per hour and 15 per day per account |
| Sign-up | Verification is bound to the browser that set the password (blocks pre-account takeover); responses never reveal whether an email is registered |
| Brute force | Account lockout after 5 failures (15 min); per-IP rate limits on login, sign-up, code entry and email sending |
| XSS | React escaping, no user HTML, strict nonce-based CSP with `strict-dynamic` |
| CSRF / clickjacking | Server Actions verify Origin; `frame-ancestors 'none'`, X-Frame-Options DENY |
| Authorization | Every page, Server Action and Route Handler re-checks the session and role in the data layer; the proxy only does optimistic redirects |
| Exports | Formula-injection-safe CSV/XLSX; `no-store` downloads |
| Audit | Sign-ins, failures, lockouts, admin actions and exports are logged with IP |

"Quantum encryption" in the strict sense (QKD) needs dedicated hardware. This app
instead uses primitives that hold up against known quantum attacks: AES-256,
SHA-256/HMAC and Argon2id are symmetric or hash-based, and the TLS key exchange is ML-KEM hybrid.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Dev server (PGlite if no `DATABASE_URL`) |
| `npm run build` | Migrate Neon (if configured), then build |
| `npm run db:generate` | Create a migration after editing `lib/db/schema.ts` |
| `npm run db:migrate` | Apply migrations with drizzle-kit |
