// Hub invitations and reminders, sent by email through Brevo.
//
//   POST { action: "reminders" }                                   public, idempotent (pg_cron calls it
//        every 10 minutes): emails the event reminders that are due, 1 day and 2 hours before,
//        and any connect invitation still waiting for its email.
//   POST { action: "connect_invites" }                             public, idempotent (a database trigger
//        calls it): emails new invitations to connect; the button opens the sender's profile.
//   POST { action: "invite_guest", event_id, name, email, note? }  signed-in member
//        200 { status: "invited" | "member_notified" }
//   POST { action: "guest_lookup", token }                         public
//   POST { action: "guest_respond", token, answer: "accept" | "decline" }   public
//   POST { action: "guest_room", token }                           public: the Townhall room for an
//        accepted guest, from 10 minutes before the start until the end.
//   POST { action: "invite_group", team_id, people: [{ name, email }], note? }   lead or admin
//        200 { results: [{ email, status: "invited" | "added" | "already_in" | "unsubscribed" | "error" }] }
//   POST { action: "group_lookup", token }                         public
//   POST { action: "group_accept", token }                         public; signed in -> joins;
//        new email -> creates the account, joins, and returns { email, token_hash } for verifyOtp.
//   POST { action: "group_decline", token }                        public
//   4xx  { error, code }
//
// Secrets: BREVO_API_KEY, BREVO_SENDER_EMAIL, BREVO_SENDER_NAME, SITE_URL (same as legacy-invite).
// Invitation links carry a token derived from the service key and the row id (HMAC),
// so reminder emails can repeat the guest's link; only its SHA-256 hash is stored.

import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const fail = (status: number, code: string, error: string) => json(status, { error, code });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const GUEST_INVITES_PER_DAY = 10;
const GROUP_INVITES_PER_DAY = 20;

const site = () => (Deno.env.get("SITE_URL") ?? "https://www.educatefor.life").replace(/\/$/, "");
const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

async function sha256(text: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function tokenFor(kind: "guest" | "group", id: string) {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  return b64url(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${kind}:${id}`))));
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const clean = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

// ---- email -------------------------------------------------------------------------
type Mail = {
  to: string; toName?: string | null; subject: string; heading: string; paragraphs: string[];
  quote?: string | null; quoteBy?: string | null; button?: { label: string; href: string };
  footer?: string; tag: string;
};

function render(m: Mail) {
  const p = m.paragraphs.map((t) => `<p style="margin:0 0 14px">${t}</p>`).join("");
  const quote = m.quote
    ? `<p style="margin:0 0 16px;padding:10px 14px;border-left:3px solid #14b8a6;background:#f0fdfa">"${esc(m.quote)}"` +
      `${m.quoteBy ? ` &ndash; ${esc(m.quoteBy)}` : ""}</p>`
    : "";
  const button = m.button
    ? `<p style="margin:22px 0"><a href="${esc(m.button.href)}" style="display:inline-block;background:#0f766e;color:#ffffff;` +
      `padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:600">${esc(m.button.label)}</a></p>` +
      `<p style="margin:0 0 12px;font-size:12px;color:#6b7280">Or open this link: <a href="${esc(m.button.href)}" style="color:#6b7280">${esc(m.button.href)}</a></p>`
    : "";
  const footer = m.footer ? `<p style="margin:18px 0 0;font-size:12px;color:#6b7280">${m.footer}</p>` : "";
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#f6f7f9">` +
    `<div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;` +
    `font-family:Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;color:#1f2933">` +
    `<div style="background:#0f1a1f;color:#ffffff;padding:12px 24px;font-weight:700">Educatefor<span style="color:#14b8a6">.Life</span></div>` +
    `<div style="padding:28px 24px"><h2 style="margin:0 0 12px;font-size:21px">${esc(m.heading)}</h2>${p}${quote}${button}${footer}</div></div></body></html>`;
}
const plain = (html: string) => html.replace(/<[^>]+>/g, "")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
const toText = (m: Mail) =>
  [m.heading, ...m.paragraphs.map(plain), m.quote ? `"${m.quote}"` : "",
    m.button ? `${m.button.label}: ${m.button.href}` : "", m.footer ? plain(m.footer) : ""]
    .filter(Boolean).join("\n\n");

const send = async (m: Mail) => (await deliver(m)).error;

async function deliver(m: Mail): Promise<{ error: string | null; messageId?: string }> {
  const key = Deno.env.get("BREVO_API_KEY");
  if (!key) return { error: "not_configured" };
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 15_000);
  try {
    const res = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": key, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        sender: {
          email: Deno.env.get("BREVO_SENDER_EMAIL") ?? "support@educatefor.life",
          name: Deno.env.get("BREVO_SENDER_NAME") ?? "Educatefor.Life",
        },
        to: [{ email: m.to, ...(m.toName ? { name: m.toName } : {}) }],
        subject: m.subject, htmlContent: render(m), textContent: toText(m), tags: [m.tag],
      }),
      signal: ctl.signal,
    });
    if (!res.ok) return { error: `brevo_${res.status}` };
    const body = await res.json().catch(() => ({}));
    return { error: null, messageId: body?.messageId };
  } catch {
    return { error: "brevo_unreachable" };
  } finally {
    clearTimeout(t);
  }
}

// deno-lint-ignore no-explicit-any
type Db = SupabaseClient<any>;

async function suppressed(db: Db, email: string) {
  const { data } = await db.from("email_contacts")
    .select("unsubscribed_at, hard_bounced_at, spam_reported_at").eq("email", email).maybeSingle();
  return Boolean(data?.unsubscribed_at || data?.spam_reported_at || data?.hard_bounced_at);
}

async function firstName(db: Db, userId: string) {
  const { data } = await db.from("profiles").select("first_name, full_name, display_name").eq("user_id", userId).maybeSingle();
  return (data?.first_name || data?.display_name || data?.full_name || "A member").split(" ")[0];
}

/** "Tue 5 January, 18:00 (Copenhagen time)" — emails are in the community's home time zone. */
function when(startsAt: string, endsAt: string | null) {
  const tz = "Europe/Copenhagen";
  const d = new Date(startsAt);
  const day = d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "long", timeZone: tz });
  const t = (x: Date) => x.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: tz });
  return `${day}, ${t(d)}${endsAt ? ` to ${t(new Date(endsAt))}` : ""} (Copenhagen time)`;
}
function placeText(e: { location_kind: string; address: string | null }) {
  if (e.location_kind === "townhall") return "Online, in our Townhall video room";
  if (e.location_kind === "group") return "Online, in the work group's video room";
  if (e.location_kind === "in_person") return e.address ? `In person: ${e.address}` : "In person";
  return "Online (link on the event page)";
}
const EVENT_COLS = "id, title, description, kind, starts_at, ends_at, location_kind, location_url, address, capacity, guests_per_member, team_id, created_by";

async function caller(req: Request): Promise<string | null> {
  const c = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data } = await c.auth.getUser();
  return data?.user?.id ?? null;
}
async function isAdmin(db: Db, userId: string) {
  const { data } = await db.from("user_roles").select("role").eq("user_id", userId).eq("role", "admin").maybeSingle();
  return Boolean(data);
}

// ---- invitations to connect ------------------------------------------------------------
/** Emails the open connect invitations that have not had their email yet. Each is claimed once. */
async function sendConnectInvites(db: Db): Promise<number> {
  const { data, error } = await db.rpc("claim_connect_invite_emails");
  if (error) { console.error("claim_connect_invite_emails", error.message); return 0; }
  const rows = (data ?? []) as {
    invite_id: string; from_user: string; to_user: string; email: string | null; to_first: string;
    from_name: string; from_headline: string | null; note: string | null;
  }[];
  let sent = 0;
  for (const r of rows) {
    const log = (patch: Record<string, unknown>) => db.from("connect_invite_emails").update(patch).eq("invite_id", r.invite_id);
    if (!r.email || !EMAIL.test(r.email) || await suppressed(db, r.email)) {
      await log({ next_try_at: null, result: "suppressed" });
      continue;
    }
    const subject = `${r.from_name} would like to connect with you`;
    const { error: err, messageId } = await deliver({
      to: r.email, toName: r.to_first, tag: "connect-invite", subject,
      heading: `Hi ${r.to_first}, you have an invitation to connect`,
      paragraphs: [
        `<b>${esc(r.from_name)}</b>${r.from_headline ? ` (${esc(r.from_headline)})` : ""} would like to connect with you on Educatefor.Life.`,
        "Have a look at their profile, then accept or decline there.",
      ],
      quote: r.note, quoteBy: r.from_name,
      button: { label: "View profile and answer", href: `${site()}/members/${r.from_user}?invite=1` },
      footer: `You get this because a fellow member invited you. If you decline, ${esc(r.from_name)} is not notified.`,
    });
    if (err) { await log({ result: err }); continue; } // next_try_at is already set by the claim
    const now = new Date().toISOString();
    await log({ sent_at: now, next_try_at: null, result: "sent" });
    // Admin email log; it also counts towards the day's Brevo budget that bulk invites respect.
    await db.from("member_emails").insert({
      kind: "connect_invite", email: r.email, member_name: r.to_first, user_id: r.to_user, subject,
      sent_at: now, sent_by: r.from_user, brevo_message_id: messageId ?? null, status: "sent", status_at: now,
    });
    sent++;
  }
  return sent;
}

// ---- guests --------------------------------------------------------------------------
async function guestByToken(db: Db, token: string) {
  if (!TOKEN.test(token)) return null;
  const { data } = await db.from("event_guests").select("id, event_id, invited_by, name, email, note, status")
    .eq("token_hash", await sha256(token)).maybeSingle();
  return data;
}
function seatsLeft(db: Db, eventId: string, capacity: number | null) {
  if (!capacity) return Promise.resolve(Infinity);
  return Promise.all([
    db.from("community_event_attendees").select("user_id", { count: "exact", head: true }).eq("event_id", eventId).eq("status", "going"),
    db.from("event_guests").select("id", { count: "exact", head: true }).eq("event_id", eventId).eq("status", "accepted"),
  ]).then(([a, g]) => capacity - (a.count ?? 0) - (g.count ?? 0));
}
const windowOpen = (e: { starts_at: string; ends_at: string | null }) => {
  const now = Date.now(), start = new Date(e.starts_at).getTime();
  const end = e.ends_at ? new Date(e.ends_at).getTime() : start + 2 * 3600_000;
  return now >= start - 10 * 60_000 && now <= end;
};

// ---- groups ---------------------------------------------------------------------------
async function groupInviteByToken(db: Db, token: string) {
  if (!TOKEN.test(token)) return null;
  const { data } = await db.from("work_group_invitations")
    .select("id, team_id, invited_by, name, email, note, status, expires_at")
    .eq("token_hash", await sha256(token)).maybeSingle();
  return data;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return fail(405, "bad_request", "POST only");
  let input: Record<string, unknown>;
  try { input = await req.json(); } catch { return fail(400, "bad_request", "Invalid JSON"); }
  const db: Db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
  const action = String(input.action ?? "");

  if (action === "connect_invites") return json(200, { ok: true, sent: await sendConnectInvites(db) });

  // ---- reminders ---------------------------------------------------------------------
  if (action === "reminders") {
    const { data: due, error } = await db.rpc("claim_due_reminders");
    if (error) return fail(500, "db_error", "Could not read reminders");
    const rows = (due ?? []) as { event_id: string; kind: string; recipient: string; guest_id: string | null; email: string | null; name: string | null }[];
    const events = new Map<string, Record<string, string | null>>();
    let sent = 0;
    for (const r of rows) {
      if (!r.email || !EMAIL.test(r.email) || await suppressed(db, r.email.toLowerCase())) continue;
      if (!events.has(r.event_id)) {
        const { data } = await db.from("community_events").select(EVENT_COLS).eq("id", r.event_id).maybeSingle();
        if (data) events.set(r.event_id, data);
      }
      const e = events.get(r.event_id);
      if (!e) continue;
      const href = r.guest_id
        ? `${site()}/guest?token=${await tokenFor("guest", r.guest_id)}`
        : `${site()}/events/${e.id}`;
      const soon = r.kind === "2h";
      const err = await send({
        to: r.email, toName: r.name, tag: "event-reminder",
        subject: soon ? `Starting in 2 hours: ${e.title}` : `Tomorrow: ${e.title}`,
        heading: soon ? `${e.title} starts in 2 hours` : `${e.title} is tomorrow`,
        paragraphs: [
          `Hi ${esc(r.name ?? "there")}, a reminder that you're going.`,
          `<b>${esc(when(e.starts_at!, e.ends_at))}</b><br>${esc(placeText(e as { location_kind: string; address: string | null }))}`,
          e.location_kind === "townhall" ? "The join button opens 10 minutes before the start." : "",
        ].filter(Boolean),
        button: { label: e.location_kind === "townhall" ? "Open the event" : "See the details", href },
        footer: r.guest_id ? "You get this because a member invited you to this event." : "You get this because you said you're going. Change your answer on the event page.",
      });
      if (err) await db.from("event_reminders_sent").update({ email_error: err })
        .eq("event_id", r.event_id).eq("recipient", r.recipient).eq("kind", r.kind);
      else sent++;
    }
    const connect = await sendConnectInvites(db);
    return json(200, { ok: true, due: rows.length, sent, connect });
  }

  // ---- invite a guest ---------------------------------------------------------------
  if (action === "invite_guest") {
    const userId = await caller(req);
    if (!userId) return fail(401, "not_authenticated", "Sign in first");
    const eventId = String(input.event_id ?? "");
    const name = clean(input.name, 80);
    const email = clean(input.email, 254).toLowerCase();
    const note = clean(input.note, 300) || null;
    if (!UUID.test(eventId)) return fail(400, "bad_request", "Which event?");
    if (!name) return fail(400, "bad_request", "Add your guest's name");
    if (!EMAIL.test(email)) return fail(400, "bad_email", "That email address does not look right");

    const { data: e } = await db.from("community_events").select(EVENT_COLS).eq("id", eventId).maybeSingle();
    if (!e) return fail(404, "not_found", "Event not found");
    if (new Date(e.ends_at ?? e.starts_at).getTime() < Date.now()) return fail(409, "past", "This event is over");
    if (e.guests_per_member < 1) return fail(409, "no_guests", "This event does not take guests");

    const [{ count: mine }, { count: today }] = await Promise.all([
      db.from("event_guests").select("id", { count: "exact", head: true }).eq("event_id", eventId).eq("invited_by", userId),
      db.from("event_guests").select("id", { count: "exact", head: true }).eq("invited_by", userId)
        .gte("created_at", new Date(Date.now() - 86_400_000).toISOString()),
    ]);
    if ((mine ?? 0) >= e.guests_per_member) return fail(409, "limit", `You can invite ${e.guests_per_member} guests to this event`);
    if ((today ?? 0) >= GUEST_INVITES_PER_DAY) return fail(429, "limit", "That's enough invitations for today. Try again tomorrow");
    if ((await seatsLeft(db, eventId, e.capacity)) <= 0) return fail(409, "full", "This event is full");

    const inviter = await firstName(db, userId);
    const { data: existing } = await db.rpc("user_id_by_email", { _email: email });
    if (existing) {
      if (existing === userId) return fail(400, "bad_request", "That's you!");
      await db.rpc("notify", {
        _user_id: existing, _kind: "event_invite", _title: `${inviter} invited you to ${e.title}`,
        _body: when(e.starts_at, e.ends_at), _link: `/events/${e.id}`,
      });
      return json(200, { status: "member_notified" });
    }
    if (await suppressed(db, email)) return fail(409, "unsubscribed", "This person has asked not to get our emails");

    const id = crypto.randomUUID();
    const token = await tokenFor("guest", id);
    const { error: insErr } = await db.from("event_guests").insert({
      id, event_id: eventId, invited_by: userId, name, email, note, token_hash: await sha256(token),
    });
    if (insErr) {
      if (insErr.code === "23505") return fail(409, "duplicate", "This person is already invited");
      return fail(500, "db_error", "Could not save the invitation");
    }
    const link = `${site()}/guest?token=${token}`;
    const err = await send({
      to: email, toName: name, tag: "event-guest",
      subject: `${inviter} invited you to ${e.title}`,
      heading: `Hi ${name.split(" ")[0]}, you're invited`,
      paragraphs: [
        `${esc(inviter)} thinks you'd enjoy <b>${esc(e.title)}</b>, an event of Educatefor.Life, a global community of people who care about learning.`,
        `<b>${esc(when(e.starts_at, e.ends_at))}</b><br>${esc(placeText(e))}`,
      ],
      quote: note, quoteBy: inviter,
      button: { label: "I'll be there", href: link },
      footer: `No account needed. ${e.location_kind === "townhall" ? "Your guest link opens the room 10 minutes before the start. " : ""}` +
        `We'll remind you 1 day and 2 hours before. Not for you? <a href="${esc(link)}&answer=decline" style="color:#6b7280">Decline</a>. We only email you about this event.`,
    });
    if (err) {
      await db.from("event_guests").delete().eq("id", id);
      return fail(502, "email_error", "The invitation email could not be sent");
    }
    return json(200, { status: "invited" });
  }

  // ---- guest pages (public) ------------------------------------------------------------
  if (action === "guest_lookup" || action === "guest_respond" || action === "guest_room") {
    const g = await guestByToken(db, String(input.token ?? ""));
    if (!g) return json(200, { status: "invalid" });
    const { data: e } = await db.from("community_events").select(EVENT_COLS).eq("id", g.event_id).maybeSingle();
    if (!e) return json(200, { status: "invalid" });
    const inviter = await firstName(db, g.invited_by);
    const over = new Date(e.ends_at ?? new Date(new Date(e.starts_at).getTime() + 2 * 3600_000).toISOString()).getTime() < Date.now();

    if (action === "guest_respond") {
      const answer = input.answer === "decline" ? "declined" : input.answer === "accept" ? "accepted" : null;
      if (!answer) return fail(400, "bad_request", "accept or decline");
      if (over) return json(200, { status: "over" });
      if (answer === "accepted" && g.status !== "accepted" && (await seatsLeft(db, e.id, e.capacity)) <= 0) {
        return json(200, { status: "full" });
      }
      if (g.status !== answer) {
        await db.from("event_guests").update({ status: answer, responded_at: new Date().toISOString() }).eq("id", g.id);
        await db.rpc("notify", {
          _user_id: g.invited_by, _kind: "guest_answer",
          _title: answer === "accepted" ? `${g.name} is coming to ${e.title}` : `${g.name} can't make it to ${e.title}`,
          _body: null, _link: `/events/${e.id}`,
        });
      }
      g.status = answer;
    }

    if (action === "guest_room") {
      if (g.status !== "accepted") return fail(403, "not_accepted", "Say you're coming first");
      if (e.location_kind !== "townhall") return fail(409, "no_room", "This event is not in the Townhall room");
      if (!windowOpen(e)) return fail(409, "not_open", "The room opens 10 minutes before the start");
      const { data: room } = await db.from("video_rooms").select("room_url").eq("kind", "townhall").maybeSingle();
      if (!room?.room_url) return fail(503, "not_ready", "The Townhall room is not set up yet");
      return json(200, { roomUrl: room.room_url, name: g.name });
    }

    return json(200, {
      status: over ? "over" : g.status, guest_name: g.name, inviter, note: g.note,
      event: {
        title: e.title, description: e.description, kind: e.kind, starts_at: e.starts_at, ends_at: e.ends_at,
        location_kind: e.location_kind, address: e.location_kind === "in_person" ? e.address : null,
        location_url: g.status === "accepted" && e.location_kind === "link" ? e.location_url : null,
      },
      room_open: e.location_kind === "townhall" && windowOpen(e),
    });
  }

  // ---- invite people to a work group -------------------------------------------------------
  if (action === "invite_group") {
    const userId = await caller(req);
    if (!userId) return fail(401, "not_authenticated", "Sign in first");
    const teamId = String(input.team_id ?? "");
    if (!UUID.test(teamId)) return fail(400, "bad_request", "Which group?");
    const [{ data: team }, { data: lead }] = await Promise.all([
      db.from("community_teams").select("id, name, description, kind, archived_at").eq("id", teamId).maybeSingle(),
      db.from("community_team_members").select("role").eq("team_id", teamId).eq("user_id", userId).maybeSingle(),
    ]);
    if (!team || team.kind !== "workgroup" || team.archived_at) return fail(404, "not_found", "Group not found");
    if (lead?.role !== "lead" && !(await isAdmin(db, userId))) return fail(403, "forbidden", "Only the group's lead can invite");

    const people = (Array.isArray(input.people) ? input.people : []).slice(0, 10) as { name?: unknown; email?: unknown }[];
    if (!people.length) return fail(400, "bad_request", "Add at least one person");
    const { count: today } = await db.from("work_group_invitations").select("id", { count: "exact", head: true })
      .eq("invited_by", userId).gte("created_at", new Date(Date.now() - 86_400_000).toISOString());
    if ((today ?? 0) + people.length > GROUP_INVITES_PER_DAY) {
      return fail(429, "limit", `You can send ${GROUP_INVITES_PER_DAY} invitations a day. ${Math.max(0, GROUP_INVITES_PER_DAY - (today ?? 0))} left today`);
    }
    const note = clean(input.note, 300) || null;
    const inviter = await firstName(db, userId);
    const { count: members } = await db.from("community_team_members").select("user_id", { count: "exact", head: true }).eq("team_id", teamId);
    const results: { email: string; status: string }[] = [];

    for (const p of people) {
      const name = clean(p.name, 80);
      const email = clean(p.email, 254).toLowerCase();
      if (!name || !EMAIL.test(email)) { results.push({ email, status: "bad_email" }); continue; }
      const { data: existing } = await db.rpc("user_id_by_email", { _email: email });
      if (existing) {
        const { data: already } = await db.from("community_team_members").select("user_id").eq("team_id", teamId).eq("user_id", existing).maybeSingle();
        if (already) { results.push({ email, status: "already_in" }); continue; }
        await db.from("community_team_members").insert({ team_id: teamId, user_id: existing });
        await db.from("work_group_join_requests").delete().eq("team_id", teamId).eq("user_id", existing);
        await db.from("work_group_invitations").insert({
          team_id: teamId, invited_by: userId, name, email, note, status: "added", user_id: existing, responded_at: new Date().toISOString(),
        });
        await db.rpc("notify", {
          _user_id: existing, _kind: "group_added", _title: `${inviter} added you to ${team.name}`,
          _body: note, _link: "/hub#groups",
        });
        results.push({ email, status: "added" });
        continue;
      }
      if (await suppressed(db, email)) { results.push({ email, status: "unsubscribed" }); continue; }
      const { data: open } = await db.from("work_group_invitations").select("id").eq("team_id", teamId).eq("email", email)
        .eq("status", "invited").gt("expires_at", new Date().toISOString()).maybeSingle();
      if (open) { results.push({ email, status: "already_invited" }); continue; }

      const id = crypto.randomUUID();
      const token = await tokenFor("group", id);
      const { error: insErr } = await db.from("work_group_invitations").insert({
        id, team_id: teamId, invited_by: userId, name, email, note, token_hash: await sha256(token),
      });
      if (insErr) { results.push({ email, status: "error" }); continue; }
      const link = `${site()}/invite?token=${token}`;
      const err = await send({
        to: email, toName: name, tag: "group-invite",
        subject: `${inviter} invited you to join ${team.name}`,
        heading: `Hi ${name.split(" ")[0]}, join our work group?`,
        paragraphs: [
          `${esc(inviter)} started <b>${esc(team.name)}</b> on Educatefor.Life, a global community of people who care about learning.`,
          `<b>${esc(team.name)}</b><br>${esc(team.description ?? "")}${members ? ` ${members} ${members === 1 ? "member" : "members"}.` : ""}`,
        ],
        quote: note, quoteBy: inviter,
        button: { label: "Accept and join", href: link },
        footer: `Membership is free. The link works for 30 days. Not interested? <a href="${esc(link)}&answer=decline" style="color:#6b7280">Decline</a>. We won't email you again about this invitation.`,
      });
      if (err) {
        await db.from("work_group_invitations").delete().eq("id", id);
        results.push({ email, status: "error" });
      } else results.push({ email, status: "invited" });
    }
    return json(200, { results });
  }

  // ---- group invitation pages (public) ---------------------------------------------------
  if (action === "group_lookup" || action === "group_accept" || action === "group_decline") {
    const inv = await groupInviteByToken(db, String(input.token ?? ""));
    if (!inv) return json(200, { status: "invalid" });
    const { data: team } = await db.from("community_teams").select("id, name, description, archived_at").eq("id", inv.team_id).maybeSingle();
    if (!team || team.archived_at) return json(200, { status: "invalid" });
    const status = inv.status !== "invited" ? inv.status
      : new Date(inv.expires_at) < new Date() ? "expired" : "valid";

    if (action === "group_decline") {
      if (inv.status === "invited") {
        await db.from("work_group_invitations").update({ status: "declined", responded_at: new Date().toISOString() }).eq("id", inv.id);
      }
      return json(200, { status: inv.status === "invited" ? "declined" : status });
    }

    if (action === "group_lookup") {
      const [inviter, { count }] = await Promise.all([
        firstName(db, inv.invited_by),
        db.from("community_team_members").select("user_id", { count: "exact", head: true }).eq("team_id", team.id),
      ]);
      return json(200, {
        status, name: inv.name, email: inv.email, inviter, note: inv.note,
        group: { id: team.id, name: team.name, description: team.description, members: count ?? 0 },
      });
    }

    // accept
    if (status !== "valid") return json(200, { status });
    const userId = await caller(req);
    if (userId) {
      await db.rpc("accept_work_group_invitation", { _invitation_id: inv.id, _user_id: userId });
      return json(200, { status: "joined", team_id: team.id });
    }
    if (input.coc !== true) return fail(400, "coc", "Please agree to the Code of Conduct");
    const fullName = clean(input.name, 80) || inv.name;
    const { error: createErr } = await db.auth.admin.createUser({
      email: inv.email, email_confirm: true,
      user_metadata: { full_name: fullName, coc_accepted: "true", coc_version: "v1.0" },
    });
    if (createErr) {
      if (/already|exists|registered/i.test(createErr.message)) return json(200, { status: "sign_in", email: inv.email });
      return fail(500, "auth_error", "Could not create the account");
    }
    const { data: link, error: linkErr } = await db.auth.admin.generateLink({ type: "magiclink", email: inv.email });
    if (linkErr || !link?.user || !link.properties?.hashed_token) return fail(500, "auth_error", "Could not sign you in");
    await db.rpc("accept_work_group_invitation", { _invitation_id: inv.id, _user_id: link.user.id });
    const parts = fullName.split(" ");
    await db.from("profiles").update({ first_name: parts[0], last_name: parts.slice(1).join(" ") || null }).eq("user_id", link.user.id);
    return json(200, { status: "joined_new", team_id: team.id, email: inv.email, token_hash: link.properties.hashed_token });
  }

  return fail(400, "bad_request", "Unknown action");
});
