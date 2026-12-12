# Email setup for jaydi.fit

Goal: everything a customer sees comes from `@jaydi.fit`, and Supabase auth
email (confirmation, password reset) actually delivers at volume.

## Why not Gmail's "Send mail as"

Gmail's **Settings → See all settings → Accounts and Import → "Send mail as"**
does exist on a personal account. Do not build on it:

> "Starting January 2027, Gmail will no longer support the 'Send as' feature
> for third-party email addresses, such as @yahoo.com or @outlook.com."
> — Gmail Help

Anything set up that way stops working within months. Mail sent that way is
also frequently flagged as `you@gmail.com on behalf of you@jaydi.fit`.

## Two jobs, two services

| Job | What it needs | Notes |
| --- | --- | --- |
| Reading and replying to customers | A real mailbox on the domain | Every SMTP relay below is **send-only**: no inbox |
| Sending auth email from Supabase | Transactional SMTP | Brevo or Resend |

**No transactional provider gives you an inbox.** Brevo, Resend, SendGrid and
Postmark all send only. Receiving requires a mailbox from a mail host.

### Order matters

1. Set up the mailbox first (it changes the domain's MX records).
2. Then authenticate the sending domain with Brevo or Resend.
3. Then point Supabase at that SMTP relay.

---

## Step 1 — A real mailbox at info@jaydi.fit

| Provider | Rough cost | Outbound/day | Notes |
| --- | --- | --- | --- |
| **Google Workspace Business Starter** | ~$7/user/month | **2,000** via `smtp.gmail.com`, 10,000 via the relay | Same Gmail interface. `info@jaydi.fit` becomes a real account, so replies come from it. Unaffected by the 2027 deprecation. Replaces your forwarding. |
| **Fastmail** | ~$5–8/month | **4,000** (Basic) | Strong deliverability, custom domain, plain IMAP/SMTP. Says explicitly it is not a bulk sender, which is fine at auth-email volumes. |
| **Zoho Mail Lite** | ~$1/user/month | ~250 | Cheapest mainstream option with IMAP/SMTP |
| **Migadu Micro** | ~$19/year | **20** | ⚠️ 20 outbound/day is far too low for auth email. Mini ($90/yr) gives 100/day, Standard ($290/yr) 500/day. Unlimited mailboxes, per-domain pricing. |

> **Correction to earlier advice:** I suggested Migadu at $19/year. Its Micro plan
> allows only **20 outbound messages per day**, which auth email would exhaust on
> the first busy morning. If you want Migadu here, budget for Mini or Standard.

Avoid free tiers that have dropped IMAP/SMTP access.

Once the mailbox exists, forwarding `info@jaydi.fit → jaydi0026@gmail.com` is no
longer needed, because the new mailbox *is* the inbox. Keep the forward as a
safety net until you have received a test message.

### DNS for a mailbox

Every provider gives you exact values. Typically:

| Type | Name | Value | Priority |
| --- | --- | --- | --- |
| MX | `@` | `smtp.google.com` (Workspace) or your host's MX | 1 |
| TXT | `@` | `v=spf1 include:_spf.google.com ~all` | — |
| TXT | `google._domainkey` | DKIM key from the admin console | — |

---

## Step 2 — Choose the sending relay

| | **Brevo** | **Resend** |
| --- | --- | --- |
| Already have an account | ✅ (used for TGM) | No |
| Free allowance | **300 / day** (resets daily, no rollover) | ~3,000 / month, ~100 / day |
| Host | `smtp-relay.brevo.com` | `smtp.resend.com` |
| Ports | 587 (STARTTLS), 465 (SSL), 2525 | 587 (STARTTLS), 465 (SSL) |
| Username | The SMTP login shown on Brevo's SMTP page | literally `resend` |
| Password | **SMTP key** (not the API key) | API key (`re_...`) |
| Domain auth records | Brevo code TXT + DKIM + DMARC | DKIM + SPF/return-path + DMARC |
| Mailbox included | ❌ send-only | ❌ send-only |

Both work with Supabase. Brevo's daily ceiling is *higher* than Resend's free
daily ceiling, so for auth email either is sufficient at launch.

### Can one vendor do both?

Yes — every mailbox provider above also exposes SMTP. You can skip the
separate relay entirely:

| Mailbox | SMTP host | Auth | Daily cap |
| --- | --- | --- | --- |
| Google Workspace | `smtp.gmail.com:587` | App password (needs 2-Step Verification) | 2,000 messages |
| Google Workspace (relay) | `smtp-relay.gmail.com:587` | SMTP AUTH or IP allowlist | 10,000 recipients |
| Fastmail | `smtp.fastmail.com:465` | App password | 4,000 messages |

What you gain: one vendor, one DNS set, one bill, nothing to reconcile.

What you give up: **reputation isolation.** Auth email and your human inbox
share the same domain reputation. If a burst of confirmation emails gets marked
as spam, your business mail suffers with it. That is the reason most products
keep a transactional relay separate.

Recommendation: a mailbox plus Brevo costs the same as the mailbox alone
(Brevo is free), so there is little reason to merge them. Use one vendor only
if you want to minimise moving parts.

### Do not share one account across two products

The same reasoning you applied to the AI key applies here. Sharing one Brevo
account between TGM and Jaydi shares:

- the 300/day quota (a TGM burst starves Jaydi sign-ups),
- the account's sending reputation and suspension risk,
- the blast radius if a credential leaks.

**Recommended:** create a **second free Brevo account** for Jaydi. It costs
nothing and fully isolates the two.

If you would rather keep one account, then at minimum:

1. Add `jaydi.fit` as a separate domain under **Senders, Domains, IPs → Domains**.
2. Create a **dedicated SMTP key** for Jaydi under **SMTP & API → SMTP**
   (never reuse TGM's key).
3. Accept the shared quota and shared suspension risk.

Brevo supports multiple sending domains on one account, each configured
independently.

---

## Step 3 — Authenticate the domain with Brevo

1. Brevo → **Settings → Senders, Domains, IPs → Domains → Add a domain**.
2. Enter `jaydi.fit`, choose **Authenticate the domain yourself**.
3. Brevo shows the exact DNS records — **copy them, do not retype**.

Typical set:

| Type | Name | Value | Purpose |
| --- | --- | --- | --- |
| TXT | `@` | `brevo-code:xxxxxxxx` | Proves you own the domain |
| TXT | `mail._domainkey` | `v=DKIM1; k=rsa; p=MIGf...` | DKIM signing (or 2 CNAMEs for a 2048-bit key) |
| TXT | `_dmarc` | `v=DMARC1; p=none; rua=mailto:info@jaydi.fit` | DMARC reporting |

Notes:

- **SPF and MX are not required** by Brevo for domain authentication. Brevo only
  asks for those when you move to a dedicated IP, because on shared
  infrastructure it handles return-path itself.
- **One SPF record, maximum.** If the mailbox provider already published one at
  `@`, merge the `include:` values rather than adding a second record.
- **One DMARC record, maximum.** Update the existing one instead of adding a
  second.
- **Cloudflare: set these to DNS only (grey cloud).** A proxied mail record will
  not verify.
- If the domain is not authenticated, Brevo **replaces your sender address** with
  a compliant one — mail still sends, but it will not look like you.

Then generate the SMTP credentials: **Settings → SMTP & API → SMTP → Create a new
SMTP key**. Copy the login shown on that page; depending on account age it is
either your login email or an address like `[ID]@smtp-brevo.com`.

---

## Step 4 — Point Supabase at the relay

Supabase dashboard → **Authentication → Emails → SMTP Settings** (under
Authentication, not Project Settings). Toggle **Enable Custom SMTP**.

**Brevo:**

| Field | Value |
| --- | --- |
| Host | `smtp-relay.brevo.com` |
| Port | `587` (STARTTLS) or `465` (SSL) |
| Username | The SMTP login from Brevo's SMTP page |
| Password | The **SMTP key**, not the API key |
| Sender email | `info@jaydi.fit` |
| Sender name | `Jaydi` |
| Minimum interval per email | `60` seconds |

**Resend:**

| Field | Value |
| --- | --- |
| Host | `smtp.resend.com` |
| Port | `587` or `465` |
| Username | `resend` — literally that word |
| Password | API key (`re_...`) |
| Sender email | `info@jaydi.fit` |
| Sender name | `Jaydi` |
| Minimum interval per email | `60` seconds |

The sender address **must** be on the authenticated domain, or messages are
rejected or rewritten.

---

## Step 5 — Supabase auth settings

**Authentication → URL Configuration**

- Site URL: `https://www.jaydi.fit`
- Redirect URLs, add both:
  - `https://www.jaydi.fit/auth/callback`
  - `http://localhost:3000/auth/callback`

**Authentication → Rate Limits**

Raise the email rate limit above the default. The built-in Supabase mailer caps
at a couple of messages per hour; that cap is why confirmation emails appear to
vanish. With a real relay configured, set it to match the provider
(Brevo free: 300/day; Resend free: ~100/day).

**Authentication → Emails (Templates)**

Optionally restyle confirmation, recovery, magic link, invite and email_change
so they say Jaydi rather than Supabase.

---

## Confirmation links that work on any device

Supabase's default `{{ .ConfirmationURL }}` completes the PKCE flow, which needs
a `code_verifier` cookie written by the browser that started the sign-up. That
couples the link to one browser: open the email on your phone (or let an email
scanner pre-fetch it) and the exchange fails with the generic
"we couldn't confirm that link" message. `token_hash` is verified server-side by
`/auth/callback`, so it has none of that coupling and works on any device.

Use this URL in **Authentication → Emails (Templates)** for the four templates,
replacing the default `{{ .ConfirmationURL }}` href:

```
{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=signup&next=/
```

Change `type` and `next` per template:

| Template | `type` | Template line to paste |
| --- | --- | --- |
| **Confirm signup** | `signup` | `{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=signup&next=/` |
| **Reset password** | `recovery` | `{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=recovery&next=/auth/reset-password` |
| **Invite user** | `invite` | `{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=invite&next=/` |
| **Magic link** | `magiclink` | `{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=magiclink&next=/` |

`next` is passed through `safeNextPath`, so it must be a same-origin path that
starts with `/`.

### Reset password: the exact template line

**Reset password** must be exactly this, with nothing appended:

```
{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=recovery&next=/auth/reset-password
```

It is a two-hop flow, on purpose:

1. **Hop 1 — `/auth/callback`.** The server route calls
   `supabase.auth.verifyOtp({ token_hash, type: 'recovery' })`, which consumes the
   one-time token and writes a real recovery session into the browser's cookies.
   It then redirects to `safeNextPath(next)` — `/auth/reset-password`.
2. **Hop 2 — `/auth/reset-password`.** There is no token in this URL. The page
   probes the session with `getUser()`; if a session exists it shows the
   "Choose a new password" form and saves the new password with
   `updateUser({ password })`. The user is signed in when it finishes, so the
   success state never asks them to sign in again.

Because the token is verified on the server, this works when the email is opened
on a different device or browser from the one that requested the reset.

**Direct link (fallback).** `/auth/reset-password` also accepts the token itself:
if the template is ever pointed straight at the page, i.e.

```
{{ .SiteURL }}/auth/reset-password?token_hash={{ .TokenHash }}&type=recovery
```

the page calls `verifyOtp` in the browser instead. A `token_hash` with any type
other than `recovery`, a blank token, or an error redirect shows the
expired/used state instead of the form. The direct form is only a fallback: it
depends on the browser that opens the link being able to hold the resulting
session, whereas the two-hop flow always verifies server-side.

In every failure case the page says the link has expired or was already used and
offers a single action back to `/auth` ("Request a new link"). It never shows
the password form for a link it cannot verify.

`/auth` also carries the entry point: **Forgot your password?** switches the card
into a request-reset mode that calls
`resetPasswordForEmail(email, { redirectTo: `${origin}/auth/callback?next=%2Fauth%2Freset-password` })`
and always answers with the same neutral sentence, whether or not the address has
an account.

**Site URL must be `https://www.jaydi.fit`.** `{{ .SiteURL }}` is substituted
from that setting, so if it is set to the apex `https://jaydi.fit` every link
points at the apex. Only leave it on the apex if `https://jaydi.fit` is in the
redirect allowlist; otherwise the link lands on a host Supabase will not
redirect back to. Keep both callback URLs allowlisted:

- `https://www.jaydi.fit/auth/callback`
- `http://localhost:3000/auth/callback`

The code flow (`?code=...` → `exchangeCodeForSession`) still works as a fallback
for any client that redirects with a `code`, so this template change is safe to
roll out gradually.

### Diagnosing a failed confirmation

A failed callback redirects to `/auth?error=confirmation&reason=<reason>`. The
reasons are:

| Reason | Meaning | What the user sees |
| --- | --- | --- |
| `expired_or_used` | Link already consumed or past its expiry | "already been used or has expired" |
| `code_verifier_missing` | PKCE link opened in another browser | "opened in a different browser" |
| `invalid_token` | Malformed/unknown `token_hash` or bad `type` | "That link is not valid" |
| `provider_error` | Supabase returned `error`/`error_description`, or a 5xx | generic message |
| `unknown` | Anything unmapped | generic message |

Server-side, Vercel logs carry a `[auth/callback] Supabase email confirmation
failed` entry with the flow used, the reason, the Supabase error code/status/
message, and a truncated `token_hash` fingerprint (never the full token or the
session).

---

## Step 6 — Verify it actually works

1. Sign up at `https://www.jaydi.fit/auth` with a real address you can open.
2. The sender should read `Jaydi <info@jaydi.fit>`.
3. Gmail → ⋮ → **Show original** and confirm:

```
SPF:   pass
DKIM:  pass
DMARC: pass
```

4. Reply to that email and confirm it reaches the mailbox.
5. Reply from the mailbox and confirm the customer sees `info@jaydi.fit`.

---

## Common failure modes

| Symptom | Cause |
| --- | --- |
| `535` auth failure | Using the API key instead of the SMTP key, or `smtp-relay.brevo.com` typed into the username field |
| Confirmation never arrives | Custom SMTP not saved, or sender address is not on the authenticated domain |
| Sender is not what you set | Domain not authenticated, so Brevo substituted a compliant address |
| Lands in spam | DKIM not verified, or no DMARC record |
| `dmarc=fail` but `dkim=pass` | Sender domain does not align with the authenticated domain |
| Domain stuck on Pending | Record proxied in Cloudflare, or two SPF/DMARC records at the same name |
| Works for you, not for others | Still on the built-in Supabase mailer, which only delivers to project team addresses |
| Stops after a burst | Daily cap reached (Brevo 300/day, Resend ~100/day) |
