# CLAUDE.md — Educatefor.Life

Community-of-practice site for educatefor.life. Vite + React + Tailwind + shadcn/ui SPA on Vercel, Supabase backend.
Recreated 2026-10-28 from the Lovable project `96630f1e-46ba-4a76-9889-a6154b0b1cde`.

- Supabase project ref `xrqjoivtqxkrwwwkllgc` (eu-west-1). Old Lovable Cloud ref `vramcqvugmhbxeceruiy` (reachable only via the Lovable connector).
- Migrations in `supabase/migrations/` replay the Lovable history verbatim, plus `enable_pg_cron`. Apply with `supabase db push` (DB password in `.env.local`, gitignored).
- Env: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` (see `.env.example`). Types: `supabase gen types typescript --project-id xrqjoivtqxkrwwwkllgc > src/integrations/supabase/types.ts`.
- SPA routing: `vercel.json` rewrites everything except `/assets/` to `index.html`.
- Auth redirects use `window.location.origin`; add each deployed origin to Supabase Auth → URL Configuration.
- Privacy model: members see other members only through `public_profiles` / `public_legacy_members` (masked views); `legacy_members.email` is never readable by non-admins.
  - Both views are `security_invoker = off` on purpose (they run as owner so they can show every member's masked row; anon has no SELECT). Never "fix" the Supabase linter warning by switching them to invoker, and never add a blanket `USING (true)` SELECT policy on `profiles` or `legacy_members` to make a view work: in 2026-03/05 that combination first hid every other member, then exposed all 642 legacy emails to any signed-in account (fixed 2026-11-04, migration `20261104140000`).
  - Base-table policies are own-row (match `auth.jwt() ->> 'email'`, not `auth.users`, which `authenticated` cannot read) plus admin/moderator.
  - Re-test after any change: `begin; set local role authenticated; set local request.jwt.claims = '{"sub":"<member uuid>","role":"authenticated","email":"x@example.invalid"}'; select count(email) from legacy_members;` must be 0, and `select count(*) from public_profiles` must equal all profiles.
- Legacy member avatars are rehosted in the `avatars` bucket under `legacy/<id>.<ext>` (done 2026-10-28); no Mighty Networks URLs remain.

## Admins edit members (Lazi, 2026-12-29)

- "Edit as admin" on any profile opens `/admin/members/:userId` or `/admin/members/legacy/:legacyId` (`pages/AdminEditMember.tsx`). Migration `20261230090000_admin_edit_members.sql` gives admins write access to `profiles`, `member_work`, `member_interests` and avatar uploads; only changed fields are sent. The matching consent (`matching_opt_in`) is the member's own and is not editable there.
- **Emails change only through the `member-account` function** (`admin_set_email`): the login email in `auth.users` (at once, no confirmation mail), `email_contacts` and Brevo; for legacy members `set_legacy_email()`, which also ends open invites. Never write `legacy_members.email` directly.
- Admins read the full `profiles` row on `/members/:userId`, plus the login email from `admin_member_account()`. The onboarding questions and answers (`WelcomeAnswers`) show to the member and to admins; the question wording lives in `lib/welcome.ts`.

## Merging and deleting members (Lazi, 2026-12-30)

- "Merge or delete members" in the directory (admins; `MergeMembersDialog`, `DeleteMembersDialog`, `lib/memberDuplicates.ts`). While it is on, the list also shows email addresses and the accounts the directory leaves out (signup not finished, hidden).
- Everything goes through `member-account` (`admin_merge`, `admin_delete`), which calls the service-role functions in migration `20261231090000_merge_delete_members.sql` and then updates Brevo. Never delete rows from `legacy_members` or `auth.users` directly.
- `admin_merge_members()` is one transaction. An account always wins over a legacy record. `move_member_rows()` follows every foreign key to `auth.users`; **a new table that stores a member id without such a foreign key must be added there by hand**.
- Admin accounts can't be deleted or merged away. `matching_opt_in` stays the kept account's own. An unsubscribe from any merged address counts for the merged member, also later (`remove_member()` looks up `removed_members.merged_emails`).
- Both leave a row in `removed_members` (`merged`, `deleted_by_admin`), shown at `/admin/removed`.

## Video rooms (Whereby Embedded)

Same Whereby account as Sprinthero (`stakeholder-agency.whereby.com`); pattern copied from `~/sprinthero` (`whereby.server.ts`, `TeamRoom.tsx`).

- **Townhall** `/townhall`: one unlocked group room for signed-in members (jump straight in); admins get the host link. **Team rooms** `/teams/:teamId/room`: one locked room per `community_teams` row; every team member (and admins) gets the host link so they can admit guests. Teams have no UI yet: admins add rows to `community_teams` / `community_team_members` for now.
- Rooms are made lazily by the `video-room` edge function on first use (`efl-` name prefix, ~5-year end date, `roomMode: group`). `video_rooms` / `video_room_hosts` are service-role only; the browser never reads a room URL except from that function. The host link (`?roomKey=`) is a credential: never log or return it to non-hosts.
- Needs the Supabase secret `WHEREBY_API_KEY` (`supabase secrets set`), and Whereby's **Allowed domains** must list `https://educatefor.life` and `https://www.educatefor.life` (a missing domain renders the room blank; previews can never work).
- The page shows nothing until the member presses Join, so the browser does not ask for camera/microphone on arrival. Errors come back as `code`; the client owns the wording.
- Not built: recording controls, scheduled sessions, who-is-in-the-room, an admin UI for teams.

## Builders terms (`/admin/builder-terms`)

- `builder_terms` (migration `20261229150000_builder_terms.sql`) holds the Path A revenue share, Path B monthly fee, currency and Seeds rate (`seeds_per_unit` = Seeds per 1.00 of the currency). Append-only: each save adds a row, the newest is current. Write only through `save_builder_terms()`; members and visitors read through `public_builder_terms()`, which is empty while `show_on_site` is off.
- The application form (`/builders/apply`, `?path=a|b` preselects) stores `path` and `terms_id`, the version of the terms the applicant saw (migration `20261229160000_application_paths.sql`). It reads `current_builder_terms()`, which ignores `show_on_site`: applicants always see what they agree to. The `guard_builder_application` trigger refuses an outdated `terms_id` (`terms_changed`).
- **Paying Path B with Seeds** (migration `20261229180000_event_seeds_and_fee.sql`): `builder_fee_payments`, one row per paid month, written only by `pay_builder_fee_with_seeds()`, which also adds the negative ledger row. `my_builder_fee()` gives the price: the fee the member agreed to when applying (`terms_id`), at today's Seeds rate. A month starts when it is paid, or when the paid one ends; at most one month ahead. UI: `BuilderFee` in `MemberCard`. An unpaid month blocks nothing yet.
- Not built: taking payments in money.

## Seeds

- Migration `20261229170000_seeds.sql`. `seed_entries` is the ledger and a balance is always its sum (`my_seed_balance()`); never store a balance elsewhere. Rows are written only by database functions.
- Earning (Lazi, 2026-12-29): the people who benefited confirm. A member sends a claim (`claim_seeds()`, the "Earn Seeds" dialog in `MemberCard`). `confirm_by` on the activity says who confirms: `member` (the one who was helped), `audience` (participants open the claim's link or QR code, `/seeds/confirm/:claimId`; enough confirmations credit it) or `admin`. After `admin_due_at` the claim shows up for admins at `/admin/seeds`, who can decide earlier and overrule any decision.
- In a video call (`SessionSeeds` in `VideoRoom`) the facilitator asks and everyone in the same call gets the question above the video, over a Realtime broadcast that carries only the claim id. It sits beside the Whereby room, not inside it.
- Scheduled activities (Lazi, 2026-12-29): the organiser chooses in `EventForm` whether to request Seeds (`community_events.seed_activity_id`; empty = nobody is asked, no Seeds). The pg_cron job `ask-event-seeds` runs `ask_event_seeds()` every minute: five minutes before the end it opens one audience claim (`seed_claims.event_id`) and notifies the participants. Participants are the members who entered our video room (`event_call_joins`, via `join_event_call()`), or for links and in-person events those who said they are going. "I led this session" shows only when no event is scheduled in the room, and `claim_seeds()` refuses a hand-made session claim on a day the member had an event.
- `settle_seed_claim()` is the only place a claim is decided and Seeds move. Overruling an approval adds a negative ledger row; nothing is edited or deleted. A claim keeps the title, Seeds and number of confirmations needed as they were when it was sent.
- `seed_activities`: admins set the Seeds per activity; without a number, or switched off, members don't see it. Thanks in chat (`contribution_events`) do not earn Seeds yet.

## Legacy members: free for life, no Seeds (Lazi, 2026-12-30)

- Members with `profiles.is_legacy_member` (activated a legacy account) join all community activities at no charge and don't earn Seeds. They can host and contribute like everyone else. Migration `20270102090000_legacy_free_access.sql`.
- **Nothing charges for activities yet. Whatever adds a price to one must let `has_legacy_access(user_id)` in for free.**
- Builders Path B is free for them too: `my_builder_fee()` returns 0 (migration `20270103090000_legacy_path_b_free.sql`), and `pathCost()` says so.
- The status is personal. People they invite are ordinary new members and pay as everyone else; never copy `is_legacy_member` to an invited or referred member.
- The database refuses their claims and approvals (`legacy_member`) and clears `community_events.seed_activity_id` on events they organise. On becoming Legacy, open claims turn `withdrawn`; Seeds they already have stay.
- UI: `LegacyStatus` replaces the Seeds balance (`isLegacyMember()` in `lib/legacy.ts`). They still confirm other members' claims.
- Signing up with the email of a legacy record (`ProfileSetup`) also makes a member Legacy: the `legacy_record_claimed` trigger does it when the record is deleted.

## How members want to contribute (Lazi, 2026-12-30)

- Last step of `/profile/setup` (`ContributeFields`): free text (`profiles.contribute_note`) plus any of the Seeds activities (`profiles.contribute_activities`, ids of `seed_activities`; migration `20270101090000_contribute.sql`). New members must give at least one of the two; members who edit their profile may leave it empty.
- Ticking records interest and never earns Seeds. Activity descriptions show here and in the Earn Seeds dialog, so word them as what you do ("Lead a session"), not what you did.
- Shown on the profile to the member and admins only (`ContributeAnswers`). Find volunteers with `contribute_activities @> ARRAY['<activity id>']::uuid[]`; there is no search page yet.

## Activity hub (/hub)

The members' home base (migration `20261220090000_activity_hub.sql`): Townhall banner, the chat built in (`components/hub/HubChat.tsx`, latest 40 messages; /chat keeps the full history), Coming up, Townhall recordings, For you links, work groups.

- **One home page**: the Dashboard was folded into the Hub; `/dashboard` redirects to `/hub`. `EventBar` (live or next community event) sits at the top. `components/hub/MemberCard.tsx` holds everything personal (profile, membership, matching switch, directory, history, admin review count): right column from `md` up, and the `/me` page behind the phone "Me" tab.
- **Coming up** = `community_events` (+ `community_event_attendees` for "I'm going"). Admins add any activity from the Hub; work group leads add their own group's. No link = the Townhall (or the group's room).
- **Recordings** = `community_recordings`, links added by admins (YouTube/Vimeo play inline via `lib/video-embed.ts`). Whereby recording is not wired up.
- **Work groups** = `community_teams` with `kind = 'workgroup'`, visible to every member; `join_mode` open or request. All writes go through RPCs (`create_work_group`, `join_work_group`, `leave_work_group`, `decide_work_group_request`); `list_work_groups()` returns counts and the caller's role. Each group gets the existing team video room.
- **Since your last visit** = `hub_visits` (not a profiles column, so `updated_at` stays meaningful) + `hub_since()`; the page reads the counts, then calls `mark_hub_visit()`.
- **Announcements** = `hub_announcements` (migration `20261222090000_hub_announcements.sql`), top of the Hub's main column, collapsed by default to the latest post's headline and first six lines (click to expand). Admins and event hosts (`can_host_events()`) post, pin, edit and remove their own; admins can change any. Optional link (https:// or an internal /path). Optional photo/graphic (migration `20261222100000_announcement_images.sql`): public bucket `announcement-images`, `<uid>/<uuid>.<ext>`, resized in the browser to 1600px WebP (GIFs kept), shown uncropped via `AnnouncementImage`.
- **Newest members** (`components/hub/NewMembers.tsx`) = the latest 12 onboarded members with a photo, from `public_profiles` by `created_at`; the frame is only as wide as its tiles and auto-scrolls in a loop when they don't fit. **From the Library** (`components/hub/LibraryShowcase.tsx`) = interviews first, then featured talks, from `data/library.ts` (shared with `/library`; add new videos there).
- **Who is in the Townhall** comes from the shared chat presence channel: the Townhall page tracks `room: 'townhall'` while the member is in the call.

### Events and invitations (migration `20261221090000_events_invites.sql`)

- **Events** have a place (`location_kind`: townhall, group, link, in_person), seats (`capacity`, enforced by the `check_event_seats` trigger, accepted guests count), `guests_per_member`, reminder flags and a `series_id` for repeats (weekly x12 or monthly nth weekday x6, created as separate rows by `pages/EventForm.tsx`). Pages: `/events/:id` (RSVP going/maybe/no, calendar links, comments in `event_comments`, invite a guest), `/events/new`, `/events/:id/edit`.
- **Who creates events**: admins, members in `event_hosts` (given at `/admin/event-hosts`, see `can_host_events()`), and work group leads for their own group (kind `workgroup`).
- **Notifications** (`notifications`, the bell in the navbar, realtime) are written only server-side via `notify()`.
- **Reminders**: pg_cron job `hub-event-reminders` (migration `20261221090100`) calls the `hub-mail` edge function every 10 minutes; `claim_due_reminders()` hands out each 1-day / 2-hour reminder once (log in `event_reminders_sent`) and writes the in-app notification; hub-mail emails members and accepted guests via Brevo.
- **Guests** (`event_guests`): invited from the event page through hub-mail; their page is `/guest?token=` (answer, details, and the Townhall room from 10 minutes before for `location_kind = 'townhall'`). Members' emails get an in-app notice instead.
- **Work group invitations** (`work_group_invitations`): leads invite by name and email (hub-mail `invite_group`, 20 a day, links last 30 days). Existing members are added directly. `/invite?token=` creates the account (`auth.admin.createUser`, Code of Conduct consent in metadata), joins the group, signs in with a magic-link token and goes to profile setup.
- **Connect invitations** (`chat_invites`, kind `connect`) are emailed too (migration `20261227090000`): a trigger wakes hub-mail `connect_invites`; `claim_connect_invite_emails()` hands out each one once, at most one email per sender and receiver in 7 days, never to unsubscribed addresses; log in `connect_invite_emails` (service role only) and `member_emails`. The button opens `/members/<sender>?invite=1`, where `ConnectRequest` has Accept and Decline. Signed-out members sign in first and come back (`lib/returnTo.ts`, `WelcomeGuard`).
- Invitation tokens are an HMAC of the row id with the service role key (so reminders can repeat a guest's link); only the SHA-256 hash is stored. Rotating the service key breaks open invitation links.

