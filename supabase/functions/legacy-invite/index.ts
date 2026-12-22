// Legacy member invitations: an admin emails a legacy member (through Brevo) a
// personal link that activates their account on the new platform.
//
//   POST { action: "send", legacy_member_id, subject, body }        admin only
//        body is plain text; {{activation_link}} marks where the link goes and
//        {{first_name}} becomes the member's first name.
//        200 { ok, invitation_id, sent_at }
//   POST { action: "send_bulk", legacy_member_ids[<=25], subject, body, batch_id?, total_count? }  admin only
//        One personal invite each. The first call creates an email_batches row; pass its
//        batch_id on the following calls. Skips unsubscribed, spam-reported and bounced addresses,
//        and stops at DAILY_LIMIT invites a day (Brevo free plan: 300 emails a day).
//        200 { ok, batch_id, results: [{ legacy_member_id, result: sent | skipped | failed, message? }] }
//   POST { action: "send_test", subject, body }                      admin only
//        Sends the email to the admin's own address with links that do not work. Not recorded.
//   POST { action: "lookup", token }                                 public
//        200 { status: valid | expired | revoked | activated | invalid, first_name? }
//   POST { action: "activate", token }                               public
//   POST { action: "decline", token }                                public
//        200 { status: "declined" }  member leaves the directory (remove_member 'declined_invitation')
//        200 { email, token_hash }  -> client: auth.verifyOtp({ token_hash, type: "magiclink" })
//   4xx  { error, code }
//
// Secrets: BREVO_API_KEY (required), BREVO_SENDER_EMAIL, BREVO_SENDER_NAME, SITE_URL,
//          BREVO_LEGACY_LIST_NAME (default "Legacy invited").
// Tokens are 32 random bytes; only their SHA-256 hash is stored. Nothing secret is logged.
//
// Sync to Brevo (Supabase public.email_contacts stays the record; Brevo is a copy):
//   on send      -> contact upserted into the "Legacy invited" list with FIRSTNAME, LASTNAME,
//                   LEGACY_STATUS=invited, LEGACY_INVITED_AT, ACTIVATION_LINK
//   on activate  -> LEGACY_STATUS=activated, LEGACY_ACTIVATED_AT, ACTIVATION_LINK cleared
//   on decline   -> LEGACY_STATUS=declined, links cleared
// Every invite email ends with a "Decline this invitation" link (also DECLINE_LINK in Brevo).
// The first send also makes sure the attributes, the list and the webhooks that feed
// brevo-webhook exist. A Brevo sync failure never blocks an invite or an activation;
// it is noted in email_contacts.brevo_sync_error.
// Every invite is also logged in member_emails (subject, sent time, delivery status from brevo-webhook).

import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const fail = (status: number, code: string, error: string) => json(status, { error, code });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const LINK_MARK = "{{activation_link}}";
const NAME_MARK = "{{first_name}}";
// Invites per day (UTC). Brevo free plan: 300 emails a day in total. Override with BULK_DAILY_LIMIT.
const DAILY_LIMIT = Number(Deno.env.get("BULK_DAILY_LIMIT") ?? 250);

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

async function sha256(text: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

// ---- Brevo contacts sync ------------------------------------------------------
const BREVO = "https://api.brevo.com/v3";
const ATTRIBUTES = ["LEGACY_STATUS", "LEGACY_INVITED_AT", "LEGACY_ACTIVATED_AT", "ACTIVATION_LINK", "DECLINE_LINK"];
const TX_EVENTS = ["delivered", "hardBounce", "softBounce", "blocked", "spam", "invalid", "click", "opened", "unsubscribed"];
const MKT_EVENTS = ["spam", "hardBounce", "unsubscribed"];

async function brevo(path: string, init: RequestInit = {}): Promise<Response> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 10_000);
  try {
    return await fetch(`${BREVO}${path}`, {
      ...init,
      headers: { "api-key": Deno.env.get("BREVO_API_KEY") ?? "", "Content-Type": "application/json", Accept: "application/json" },
      signal: ctl.signal,
    });
  } finally {
    clearTimeout(t);
  }
}

// Secret path token for the webhook, derived from the service key so no extra secret is needed.
async function webhookToken() {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode("brevo-webhook"));
  return b64url(new Uint8Array(sig));
}

let listIdCache: number | null = null;

// Idempotent: attributes, folder + list, and the two webhooks. Returns the list id.
async function ensureBrevoSetup(): Promise<number> {
  if (listIdCache) return listIdCache;
  for (const name of ATTRIBUTES) {
    // 400 "already exists" is fine.
    await brevo(`/contacts/attributes/normal/${name}`, { method: "POST", body: JSON.stringify({ type: "text" }) });
  }

  const listName = Deno.env.get("BREVO_LEGACY_LIST_NAME") ?? "Legacy invited";
  const lists = await brevo("/contacts/lists?limit=50&offset=0").then((r) => r.ok ? r.json() : { lists: [] });
  let listId: number | undefined = (lists.lists ?? []).find((l: { name: string }) => l.name === listName)?.id;
  if (!listId) {
    const folders = await brevo("/contacts/folders?limit=50&offset=0").then((r) => r.ok ? r.json() : { folders: [] });
    let folderId: number | undefined = (folders.folders ?? []).find((f: { name: string }) => f.name === "educatefor.life")?.id;
    if (!folderId) {
      const f = await brevo("/contacts/folders", { method: "POST", body: JSON.stringify({ name: "educatefor.life" }) });
      if (!f.ok) throw new Error(`brevo folder ${f.status}`);
      folderId = (await f.json()).id;
    }
    const l = await brevo("/contacts/lists", { method: "POST", body: JSON.stringify({ name: listName, folderId }) });
    if (!l.ok) throw new Error(`brevo list ${l.status}`);
    listId = (await l.json()).id;
  }

  const hook = `${Deno.env.get("SUPABASE_URL")}/functions/v1/brevo-webhook?token=${await webhookToken()}`;
  for (const [type, events] of [["transactional", TX_EVENTS], ["marketing", MKT_EVENTS]] as const) {
    const existing = await brevo(`/webhooks?type=${type}`).then((r) => r.ok ? r.json() : { webhooks: [] });
    if (!(existing.webhooks ?? []).some((w: { url: string }) => w.url === hook)) {
      await brevo("/webhooks", {
        method: "POST",
        body: JSON.stringify({ url: hook, type, events, description: `educatefor.life ${type} events -> Supabase` }),
      });
    }
  }

  listIdCache = listId!;
  return listIdCache;
}

// deno-lint-ignore no-explicit-any
async function syncContact(db: any, email: string, attributes: Record<string, string>, addToList: boolean) {
  const now = new Date().toISOString();
  try {
    const listId = await ensureBrevoSetup();
    const res = await brevo("/contacts", {
      method: "POST",
      body: JSON.stringify({ email, attributes, updateEnabled: true, ...(addToList ? { listIds: [listId] } : {}) }),
    });
    if (!res.ok) throw new Error(`brevo contact ${res.status}`);
    let contactId: number | null = null;
    if (res.status === 201) { try { contactId = (await res.json())?.id ?? null; } catch { /* ignore */ } }
    await db.from("email_contacts").update({
      brevo_synced_at: now, brevo_sync_error: null, ...(contactId ? { brevo_contact_id: contactId } : {}),
    }).eq("email", email);
  } catch (e) {
    await db.from("email_contacts").update({ brevo_sync_error: String((e as Error).message ?? e).slice(0, 200) }).eq("email", email);
  }
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Plain text from the admin's editor -> simple, mail-client-safe HTML.
function toHtml(body: string, link: string, declineLink: string) {
  const button =
    `<a href="${escapeHtml(link)}" style="display:inline-block;background:#0f766e;color:#ffffff;` +
    `padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:600">Activate my Legacy account</a>`;
  const paragraphs = body.trim().split(/\n\s*\n/).map((para) => {
    if (para.trim() === LINK_MARK) return `<p style="margin:24px 0">${button}</p>`;
    const html = escapeHtml(para).replace(/\n/g, "<br>")
      .replaceAll(escapeHtml(LINK_MARK), `<a href="${escapeHtml(link)}">${escapeHtml(link)}</a>`);
    return `<p style="margin:0 0 16px">${html}</p>`;
  });
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#f6f7f9">` +
    `<div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;padding:32px;` +
    `font-family:Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;color:#1f2933">` +
    paragraphs.join("") +
    `<p style="margin:24px 0 0;font-size:12px;color:#6b7280">If the button does not work, copy this link into your browser:<br>` +
    `<a href="${escapeHtml(link)}" style="color:#6b7280">${escapeHtml(link)}</a></p>` +
    `<p style="margin:16px 0 0;font-size:12px;color:#6b7280">Not interested? ` +
    `<a href="${escapeHtml(declineLink)}" style="color:#6b7280">Decline this invitation</a> and we will remove you from our member directory.</p>` +
    `</div></body></html>`;
}

const siteUrl = () => (Deno.env.get("SITE_URL") ?? "https://www.educatefor.life").replace(/\/$/, "");

// {{first_name}} in the admin's text becomes each member's first name.
const personalise = (body: string, firstName: string | null) =>
  body.replaceAll(NAME_MARK, (firstName ?? "").trim() || "friend");

async function sendEmail(o: {
  to: string; name: string | null; subject: string; body: string; link: string; declineLink: string; tags: string[];
}): Promise<{ ok: true; messageId: string | null } | { ok: false; error: string }> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 15_000);
  let res: Response;
  try {
    res = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": Deno.env.get("BREVO_API_KEY") ?? "", "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        sender: {
          email: Deno.env.get("BREVO_SENDER_EMAIL") ?? "lars@educatefor.life",
          name: Deno.env.get("BREVO_SENDER_NAME") ?? "Educatefor.Life",
        },
        to: [{ email: o.to, ...(o.name ? { name: o.name } : {}) }],
        subject: o.subject,
        htmlContent: toHtml(o.body, o.link, o.declineLink),
        textContent: `${o.body.replaceAll(LINK_MARK, o.link)}\n\n--\nNot interested? Decline this invitation: ${o.declineLink}`,
        tags: o.tags,
      }),
      signal: ctl.signal,
    });
  } catch {
    return { ok: false, error: "Could not reach Brevo" };
  } finally {
    clearTimeout(t);
  }
  if (!res.ok) {
    let detail = "";
    try { detail = String((await res.json())?.message ?? ""); } catch { /* ignore */ }
    return { ok: false, error: `Brevo refused the email (${res.status})${detail ? `: ${detail}` : ""}` };
  }
  let messageId: string | null = null;
  try { messageId = (await res.json())?.messageId ?? null; } catch { /* ignore */ }
  return { ok: true, messageId };
}

type InviteResult =
  | { result: "sent"; invitation_id: string; sent_at: string }
  | { result: "not_sent"; http: number; code: string; message: string };

// Sends one personal Legacy invite and records it (invitation, activity log, Brevo contact).
// deno-lint-ignore no-explicit-any
async function sendInvite(db: any, adminId: string, legacyId: string, subject: string, bodyTemplate: string, batchId: string | null): Promise<InviteResult> {
  const no = (http: number, code: string, message: string): InviteResult => ({ result: "not_sent", http, code, message });

  const { data: l } = await db.from("legacy_members")
    .select("id, email, first_name, last_name, display_name").eq("id", legacyId).maybeSingle();
  if (!l) return no(404, "not_found", "Legacy member not found (maybe already activated or declined)");
  if (!l.email) return no(400, "no_email", "This legacy member has no email address");
  const name = l.display_name || [l.first_name, l.last_name].filter(Boolean).join(" ") || null;
  const email = String(l.email).trim().toLowerCase();

  const { data: status } = await db.from("email_contacts")
    .select("unsubscribed_at, hard_bounced_at, spam_reported_at").eq("email", email).maybeSingle();
  if (status?.unsubscribed_at || status?.spam_reported_at) {
    return no(409, "unsubscribed", "This member has unsubscribed from our emails");
  }
  // A single resend is allowed after a bounce (the admin may have fixed the address); bulk skips it.
  if (status?.hard_bounced_at && batchId) return no(409, "bounced", "This email address bounced before");

  const token = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const site = siteUrl();
  const link = `${site}/legacy/activate?token=${token}`;
  const declineLink = `${site}/legacy/decline?token=${token}`;
  const body = personalise(bodyTemplate, l.first_name);

  const { data: inv, error: insErr } = await db.from("legacy_invitations").insert({
    legacy_member_id: l.id, email: l.email, member_name: name,
    token_hash: await sha256(token), subject, body, sent_by: adminId,
  }).select("id, sent_at").single();
  if (insErr || !inv) return no(500, "db_error", "Could not record the invitation");

  const sent = await sendEmail({ to: l.email, name, subject, body, link, declineLink, tags: ["legacy-invite"] });
  if (!sent.ok) {
    await db.from("legacy_invitations").delete().eq("id", inv.id);
    return no(502, "brevo_error", sent.error);
  }

  // The newest invite is the only one that works.
  await db.from("legacy_invitations").update({ brevo_message_id: sent.messageId }).eq("id", inv.id);
  await db.from("legacy_invitations").update({ revoked_at: new Date().toISOString() })
    .eq("legacy_member_id", l.id).neq("id", inv.id).is("accepted_at", null).is("revoked_at", null);

  await db.from("member_emails").insert({
    batch_id: batchId, kind: "legacy_invite", email, member_name: name, legacy_member_id: l.id,
    invitation_id: inv.id, subject, sent_at: inv.sent_at, sent_by: adminId,
    brevo_message_id: sent.messageId, status: "sent", status_at: inv.sent_at,
  });

  await db.from("email_contacts").upsert({
    email, legacy_member_id: l.id, legacy_status: "invited", invited_at: inv.sent_at,
    last_event: "sent", last_event_at: inv.sent_at,
  }, { onConflict: "email" });
  await syncContact(db, email, {
    ...(l.first_name ? { FIRSTNAME: l.first_name } : {}),
    ...(l.last_name ? { LASTNAME: l.last_name } : {}),
    LEGACY_STATUS: "invited",
    LEGACY_INVITED_AT: inv.sent_at,
    ACTIVATION_LINK: link,
    DECLINE_LINK: declineLink,
  }, true);

  return { result: "sent", invitation_id: inv.id, sent_at: inv.sent_at };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return fail(405, "bad_request", "POST only");

  let input: Record<string, unknown>;
  try { input = await req.json(); } catch { return fail(400, "bad_request", "Invalid JSON"); }

  const url = Deno.env.get("SUPABASE_URL")!;
  const db = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const action = input.action;

  // ---- admin actions: send / send_bulk / send_test --------------------------
  if (action === "send" || action === "send_bulk" || action === "send_test") {
    const caller = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: u } = await caller.auth.getUser();
    const adminId = u?.user?.id;
    if (!adminId) return fail(401, "not_authenticated", "Sign in first");
    const { data: role } = await db.from("user_roles").select("role").eq("user_id", adminId).eq("role", "admin").maybeSingle();
    if (!role) return fail(403, "forbidden", "Admins only");
    if (!Deno.env.get("BREVO_API_KEY")) return fail(500, "not_configured", "Brevo is not configured");

    const subject = String(input.subject ?? "").trim();
    let body = String(input.body ?? "").replace(/\r\n/g, "\n");
    if (subject.length < 3 || subject.length > 200) return fail(400, "bad_request", "Subject must be 3-200 characters");
    if (body.trim().length < 10 || body.length > 10_000) return fail(400, "bad_request", "Message must be 10-10000 characters");
    if (!body.includes(LINK_MARK)) body = `${body.trimEnd()}\n\n${LINK_MARK}`;

    if (action === "send_test") {
      // Goes to the admin's own address. Links point nowhere, and nothing is recorded.
      const to = u!.user!.email;
      if (!to) return fail(400, "no_email", "Your admin account has no email address");
      const { data: p } = await db.from("profiles").select("first_name").eq("user_id", adminId).maybeSingle();
      const site = siteUrl();
      const r = await sendEmail({
        to, name: null, subject: `[Test] ${subject}`,
        body: personalise(body, p?.first_name ?? null),
        link: `${site}/legacy/activate?token=test-link-does-not-work`,
        declineLink: `${site}/legacy/decline?token=test-link-does-not-work`,
        tags: ["legacy-invite-test"],
      });
      if (!r.ok) return fail(502, "brevo_error", r.error);
      return json(200, { ok: true, sent_to: to });
    }

    if (action === "send") {
      const legacyId = String(input.legacy_member_id ?? "");
      if (!UUID.test(legacyId)) return fail(400, "bad_request", "legacy_member_id must be a uuid");
      const r = await sendInvite(db, adminId, legacyId, subject, body, null);
      if (r.result === "sent") return json(200, { ok: true, invitation_id: r.invitation_id, sent_at: r.sent_at });
      return fail(r.http, r.code, r.message);
    }

    // send_bulk: up to 25 members per call; the browser sends a big selection in chunks.
    const ids = Array.isArray(input.legacy_member_ids) ? input.legacy_member_ids.map(String) : [];
    if (ids.length === 0 || ids.length > 25 || ids.some((id) => !UUID.test(id))) {
      return fail(400, "bad_request", "legacy_member_ids must be 1-25 uuids");
    }
    let batchId = input.batch_id ? String(input.batch_id) : null;
    if (batchId) {
      if (!UUID.test(batchId)) return fail(400, "bad_request", "batch_id must be a uuid");
      const { data: b } = await db.from("email_batches").select("id").eq("id", batchId).maybeSingle();
      if (!b) return fail(404, "not_found", "Batch not found");
    } else {
      const total = Math.max(ids.length, Math.min(Number(input.total_count) || ids.length, 5000));
      const { data: b, error } = await db.from("email_batches").insert({
        kind: "legacy_invite", subject, body, sent_by: adminId, recipient_count: total,
      }).select("id").single();
      if (error || !b) return fail(500, "db_error", "Could not record the batch");
      batchId = b.id;
    }

    // Brevo's free plan sends 300 emails a day; keep some room for the site's other emails.
    const dayStart = new Date(); dayStart.setUTCHours(0, 0, 0, 0);
    const { count: sentToday } = await db.from("member_emails")
      .select("id", { count: "exact", head: true }).gte("sent_at", dayStart.toISOString());
    let room = DAILY_LIMIT - (sentToday ?? 0);

    const results: Record<string, unknown>[] = [];
    for (const id of ids) {
      if (room <= 0) {
        results.push({ legacy_member_id: id, result: "skipped", code: "daily_limit", message: `Today's limit of ${DAILY_LIMIT} invites is reached` });
        continue;
      }
      const r = await sendInvite(db, adminId, id, subject, body, batchId);
      if (r.result === "sent") room--;
      results.push(r.result === "sent"
        ? { legacy_member_id: id, result: "sent", sent_at: r.sent_at }
        : { legacy_member_id: id, result: r.http === 502 || r.http === 500 ? "failed" : "skipped", code: r.code, message: r.message });
    }
    return json(200, { ok: true, batch_id: batchId, results });
  }

  // ---- lookup / activate (public, by token) --------------------------------
  if (action !== "lookup" && action !== "activate" && action !== "decline") return fail(400, "bad_request", "Unknown action");
  const token = String(input.token ?? "");
  if (!TOKEN.test(token)) return json(200, { status: "invalid" });

  const { data: inv } = await db.from("legacy_invitations")
    .select("id, email, member_name, expires_at, revoked_at, accepted_at, declined_at, legacy_member_id")
    .eq("token_hash", await sha256(token)).maybeSingle();
  if (!inv) return json(200, { status: "invalid" });
  const status = inv.accepted_at ? "activated"
    : inv.declined_at ? "declined"
    : inv.revoked_at ? "revoked"
    : new Date(inv.expires_at) < new Date() ? "expired"
    : "valid";

  let firstName: string | null = null;
  if (inv.legacy_member_id) {
    const { data: l } = await db.from("legacy_members").select("first_name").eq("id", inv.legacy_member_id).maybeSingle();
    firstName = l?.first_name ?? null;
  }
  firstName = firstName ?? inv.member_name?.split(" ")[0] ?? null;

  if (action === "decline") {
    // A replaced or expired link can still be used to say no.
    if (status === "activated" || status === "declined") return json(200, { status, first_name: firstName });
    const email = String(inv.email).trim().toLowerCase();
    const now = new Date().toISOString();
    await db.from("legacy_invitations").update({ declined_at: now }).eq("id", inv.id);
    const { error: remErr } = await db.rpc("remove_member", { _email: email, _reason: "declined_invitation" });
    if (remErr) return fail(500, "db_error", "Could not record your answer");
    await db.from("email_contacts").upsert({
      email, legacy_status: "declined", last_event: "declined", last_event_at: now,
    }, { onConflict: "email" });
    await syncContact(db, email, { LEGACY_STATUS: "declined", ACTIVATION_LINK: "", DECLINE_LINK: "" }, false);
    return json(200, { status: "declined", first_name: firstName });
  }

  if (action === "lookup" || status !== "valid") return json(200, { status, first_name: firstName });

  // activate: make sure the account exists (the link proves the email), then claim.
  const { error: createErr } = await db.auth.admin.createUser({
    email: inv.email,
    email_confirm: true,
    user_metadata: inv.member_name ? { full_name: inv.member_name } : {},
  });
  if (createErr && !/already|exists|registered/i.test(createErr.message)) {
    return fail(500, "auth_error", "Could not create the account");
  }
  const { data: link, error: linkErr } = await db.auth.admin.generateLink({ type: "magiclink", email: inv.email });
  if (linkErr || !link?.user || !link.properties?.hashed_token) {
    return fail(500, "auth_error", "Could not sign you in");
  }

  const { error: actErr } = await db.rpc("activate_legacy_invitation", {
    _invitation_id: inv.id, _user_id: link.user.id,
  });
  if (actErr) {
    if (/already_activated/.test(actErr.message)) return json(200, { status: "activated", first_name: firstName });
    return fail(500, "db_error", "Could not activate the account");
  }

  const email = String(inv.email).trim().toLowerCase();
  const activatedAt = new Date().toISOString();
  await db.from("email_contacts").upsert({
    email, user_id: link.user.id, legacy_status: "activated", activated_at: activatedAt,
  }, { onConflict: "email" });
  await db.from("member_emails").update({ user_id: link.user.id }).eq("email", email).is("user_id", null);
  await syncContact(db, email, { LEGACY_STATUS: "activated", LEGACY_ACTIVATED_AT: activatedAt, ACTIVATION_LINK: "", DECLINE_LINK: "" }, false);

  return json(200, { status: "activated_now", email: inv.email, token_hash: link.properties.hashed_token });
});
