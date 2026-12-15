# Licence keys (product owner only)

Client companies self-host Team Tracker under a yearly licence. A licence is a
signed token, checked offline on the client's own server:

```
TTL1.<base64url(JSON payload)>.<base64url(Ed25519 signature)>
```

Payload: `{ v: 1, id, licensee, domains?, seats, plan, issuedAt, expiresAt, perpetual?, notes? }`.
`seats: 0` means unlimited. `expiresAt: null` (never expires) is allowed only for `plan: "free"`.

Licence keys are signed with **your private key** and verified in every copy
against the **public key** built into `lib/license.ts` (`LICENSE_PUBLIC_KEY`).
Nobody can make or change a licence without the private key, and that includes
free and lifetime licences.

## Guarantees given to clients

- **The app never locks anyone out.** If a licence is missing, expired or
  invalid, admins see a notice and everything else keeps working. The only
  restriction is that when a genuine licence's seat limit is reached, new
  people can't be added until an account is disabled or more seats are bought.
- **Verification is offline.** It never makes a network call. There is no
  phone-home, no remote check and no revocation list. The optional update
  check, which is off by default, only compares version numbers.
- **No revocation, by design.** A genuine licence stays valid until its own
  expiry date. A lifetime licence (`perpetual: true`) stays valid for ever:
  you can't cancel it, and only a code change could. Unit tests check this.
- **Server moves are free.** Without a domain lock (`domains` left out), a
  licence works at any web address, so a move doesn't need a new key.

## 1. Create your key pair (once)

```
node scripts/license/keygen.mjs            # default: ~/team-tracker-license/private.pem
node scripts/license/keygen.mjs /some/path/private.pem
```

- The script writes the private key with chmod 600 in a chmod 700 folder. It
  never overwrites an existing key and never prints it.
- It prints the public key. Paste that into `LICENSE_PUBLIC_KEY` in
  `lib/license.ts`. This has been done for the current key.

**Keep `private.pem` safe.** Store a copy in your password manager, or as an
offline backup such as an encrypted USB stick. Never commit it, email it or
paste it into chat.

- **If you lose it,** you can't issue renewals or new licences. The only fix is
  to make a new key pair and ship an update with the new public key. Clients'
  existing keys would then need re-issuing, unless you keep both public keys.
- **If it leaks,** anyone can mint licences. Make a new pair and ship an update.

## 2. Issue a licence from the command line

```
# Paid (yearly) licence
node scripts/license/issue.mjs --key ~/team-tracker-license/private.pem \
  --licensee "Acme Ltd" --seats 50 --expires 2027-12-31 [--plan standard] \
  [--domain tracker.acme.com] [--notes "PO 1234"] [--id ACME-2027]

# Free licence (seats default to unlimited, expiry optional)
node scripts/license/issue.mjs --plan free --licensee "Helping Hands NGO" \
  [--seats 25] [--expires 2028-12-31] [--notes "NGO partner"]

# Lifetime free licence: plan free, never expires, unlimited seats, perpetual
node scripts/license/issue.mjs --lifetime --licensee "My Company"
```

- The token is printed on stdout and a one-line summary on stderr.
- `--key` defaults to `~/team-tracker-license/private.pem`.
- Paid plans need both `--seats` and `--expires`. Only free licences can leave
  out `--expires` (or pass `never`).
- `--domain` can be repeated. It locks the licence to those `APP_URL` host
  names, and `*.acme.com` matches any subdomain. Leave it out unless you need it.

The client pastes the token in **Admin → Licence & support**.

## 3. Issue licences from the web (your own install only)

The page **Admin → Issue licences** (`/admin/licence/issue`) does the same
thing in the browser. It also keeps an encrypted register of every licence
issued, with search, a Free filter, **Renew** (which prefills the form) and
**Copy again**. Issuing asks for your password and is written to the audit
log, without the token.

The page only exists where both of these environment variables are set. Set
them **only on your own deployment**, never on a client's:

| Variable | Value |
| --- | --- |
| `LICENSE_SIGNING_KEY` | The private key: the PEM text, or the base64 of the PEM. Literal `\n` sequences are accepted. |
| `LICENSE_ISSUER_EMAILS` | Comma-separated emails of the admins who may issue licences (case-insensitive). |

Without both, the page and its actions return 404 for everyone, so client
copies don't reveal that the page exists. Even with both set, only signed-in
**admins** whose email is listed can use it. If the signing key doesn't match
the public key in `lib/license.ts`, the page shows a warning.

For local development only, `./.data/license-issuer.dev.json`
(`{ "keyFile": "/abs/path/private.pem", "emails": "you@example.com" }`) can
stand in for the two variables when neither is set. Production never reads
that file.

## 4. Updates

`GET /api/version` returns `{ version, releasedAt?, notesUrl? }` for the running
build. It is public and cacheable. Set `RELEASE_NOTES_URL` and optionally
`RELEASED_AT` (or `BUILD_DATE`) on your live site. Client copies that switch on
"Check for updates" fetch `UPDATE_CHECK_URL`, which defaults to
`https://teamtracker.wehelpdevs.com/api/version`, with a plain GET that sends
nothing about them.
