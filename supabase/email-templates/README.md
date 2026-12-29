# KleanAspect email templates (Supabase Auth)

Supabase sends the sign-up and password-reset emails. Its default templates say "Supabase" and
show a link; the app works with 6-digit codes, so these templates show the code (`{{ .Token }}`)
with KleanAspect branding.

Where: **Supabase → Authentication → Emails → Templates**. For each template below, set the
subject, switch the body to source/HTML, paste the file's contents and save.

| Supabase template | Subject | File |
|---|---|---|
| Confirm signup | Your KleanAspect sign-up code | `confirm-signup.html` |
| Magic Link | Your KleanAspect code | `magic-link.html` |
| Reset Password | Your KleanAspect password reset code | `reset-password.html` |

Notes
- The text says the code works for 15 minutes, matching **Authentication → Providers → Email →
  Email OTP expiration** (900 seconds). Change both together.
- The sender name and address come from **Authentication → Emails → SMTP Settings** (custom SMTP,
  e.g. Resend with `KleanAspect <no-reply@send.kleanaspect.app>`). Until custom SMTP is set up,
  Supabase's built-in sender is used, which is rate-limited.
- After saving, sign up with a new email and use "Forgot password" once to check both emails.
