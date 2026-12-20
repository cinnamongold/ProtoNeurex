# Optional Account Sync

Account sync is optional. The app works fully offline and signed out. Learning,
correction and local saves never wait for sync.

## What sync does

Sync uses a Supabase project for sign-in and one row of cloud storage per user.
The browser talks to Supabase directly with plain `fetch`; there is no npm
package or SDK.

- **Sign in with email:** `src/sync.js` sends a magic-link request to
  `POST /auth/v1/otp?redirect_to=<encoded current page URL>`. The redirect
  belongs in the query string: GoTrue reads `redirect_to` from the query and
  silently ignores a redirect placed only in the JSON body. The page URL is
  taken without its hash and without any old auth query parameters, so the
  link returns to `/ProtoNeurex/` (or the local page) instead of the site
  root. The UI shows a "check your email" state. A rate limit (HTTP 429), an
  invalid email and a service error that mentions the redirect each get a
  plain message in the Account panel.
- **Return from the link:** when Supabase redirects back with hash tokens
  (`access_token`, `refresh_token`, `expires_at`), the client stores them in
  this browser, strips the hash from the address bar and signs in. Tokens are
  sent only in the `Authorization` header, never in a request URL.
- **Code or error links:** if the URL has `?code=` or `?error=`, the client
  shows a plain error and asks for a new sign-in link. It does not crash and it
  does not try to exchange a PKCE code.
- **Token refresh:** before a request, the client refreshes the access token
  when it is within 60 seconds of expiry. If the service rejects the refresh
  (HTTP 400, 401 or 403), the stored tokens are cleared and the app asks for a
  new sign-in link. A network error or other server error (for example 5xx)
  keeps the stored tokens for a retry and shows the error in the Account panel.
- **Sign out:** clears the stored tokens, cancels any scheduled sync and stops
  all sync. Local learned data stays in this browser.

## Conflict rule

Each cloud row stores `snapshot`, `revision` and `updated_at`. The browser also
keeps a small sync record with the last synced `revision`, the user id, the last
sync time and the chosen direction. This record is separate from the brain save
format.

On sign in and on each sync:

1. If there is no cloud row, push the local snapshot. The first revision is 1.
2. If the cloud row has a higher revision, load the cloud snapshot into the
   brain. The existing validation and fresh rebuild path is used, then the local
   save is updated and the UI redraws. The UI says it loaded a newer cloud state.
3. If the local revision is higher than or equal to the cloud revision, push
   the local snapshot with the next revision (`max(local, cloud, 0) + 1`). The
   UI says it pushed local state.

Every push increases the revision, so revisions stay monotonic. The UI shows
the last sync time, revision and chosen direction.

Autosync is debounced: after the local snapshot changes while signed in, a sync
runs after a short delay (3 seconds). A **Sync now** button runs the same
conflict rule immediately.

## Privacy

The learned data is stored in the signed-in user's own row in
`public.sync_state`. Row level security (RLS) is enabled with policies that
require `auth.uid() = user_id` for select, insert and update. No other signed-in
user can read or change that row. The browser uses only the Supabase
publishable (anon) key, which is public by design. The project's service-role
key and database password are never part of the app.

Sync sends the whole brain snapshot, which can include taught examples, chat
history and settings. Use sync only if you want that data in your Supabase
account.

## Free-tier limits

The Supabase free tier has limits that matter for this app:

- **50,000 monthly active users**
- **500 MB database storage**
- A project **pauses after about a week with no database activity**. It can be
  restored from the Supabase dashboard.

For a single personal brain, the snapshot is small. For many users or large
histories, check usage in the Supabase dashboard.

## Email sender limit

The project uses Supabase's built-in email sender for magic links. That sender
is strictly rate-limited (about **2 emails per hour**) and is meant for testing.
It is not a production mail service. For reliable sign-in at scale, configure a
custom SMTP provider in Supabase Auth settings.

## Local testing

1. Run the app on port 3000:

   ```sh
   npm start
   ```

   Open `http://localhost:3000/`. The Supabase Redirect URLs already include
   `http://localhost:3000/**` and
   `https://cinnamongold.github.io/ProtoNeurex/**`.

2. Open the Account panel (the round account button in the header).
3. Enter your email and select **Send sign-in link**. Check that the panel shows
   the "check your email" state. Invalid email is rejected without a request.
4. Open the email link in the same browser tab. The link should return to
   `https://cinnamongold.github.io/ProtoNeurex/#access_token=...` on the live
   site (not the site root). The client should store the tokens, remove the
   hash from the address bar, sign in and run the first sync.
5. Teach something, then use **Sync now** or wait for debounced autosync. Sign
   out and confirm the app still learns and saves locally.

The publishable key and project URL are in `src/sync.js`. Do not add a
service-role key or a database password to the repo.

## Reproducible backend setup

`supabase/schema.sql` contains the `sync_state` table, RLS enable step and the
own-row select, insert and update policies. The live table already exists; the
SQL is kept in the repo so the setup can be recreated.

```sql
create table public.sync_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  snapshot jsonb not null,
  revision bigint not null default 1,
  updated_at timestamptz not null default now()
);
```

See `supabase/schema.sql` for the full policy statements.

## Limits and honest notes

- Sync stores one snapshot per user. It does not merge changes from two
  devices. The higher revision wins; the other side is replaced on the next
  sync. The UI states which direction was chosen.
- The email round trip depends on the Supabase project's redirect URL settings
  and on the built-in mailer. If the mailer is rate-limited, wait and request a
  new link later.
- The client does not implement PKCE code exchange. Links that return `?code=`
  are rejected with a plain message asking for a new link.
- `?error=` redirects are reported plainly; they do not crash the app.
- Network failure never blocks the app. The sync status line shows the error
  and local learning continues.
