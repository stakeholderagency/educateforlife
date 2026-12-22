// Receives Brevo webhooks (transactional and marketing) and records each email
// status in Supabase public.email_contacts, which is the record; Brevo is a copy.
//
//   POST /functions/v1/brevo-webhook?token=<derived token>
//   Body: one Brevo event (or an array of events), e.g.
//     { "event": "unsubscribed", "email": "x@y.z", "date": "...", ... }
//
// legacy-invite registers this URL with Brevo on its first send. The token is an
// HMAC of the service key, so only Brevo (which was given the URL) can post here.
// Unknown addresses are stored too, so an unsubscribe is never lost.
// Unsubscribes and spam reports also take the member out of the directory.
// Events carrying a Brevo message id also update that email's row in member_emails.

import { createClient } from "npm:@supabase/supabase-js@2";

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

async function webhookToken() {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode("brevo-webhook"));
  return b64url(new Uint8Array(sig));
}

// Constant-time compare.
function same(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// Brevo spells events differently per webhook type and version; normalise them.
function normalise(event: string): string {
  const e = event.toLowerCase().replace(/[^a-z]/g, "");
  if (e === "unsubscribed" || e === "unsubscribe") return "unsubscribed";
  if (e === "hardbounce") return "hard_bounce";
  if (e === "softbounce") return "soft_bounce";
  if (e === "spam" || e === "complaint") return "spam";
  if (e === "uniqueopened" || e === "opened" || e === "proxyopen" || e === "uniqueproxyopen") return "opened";
  if (e === "click" || e === "clicked") return "click";
  if (e === "invalid" || e === "invalidemail") return "invalid_email";
  if (e === "blocked") return "blocked";
  if (e === "deferred") return "deferred";
  return e || "unknown";
}

// Brevo's "date" field is Paris local time without a zone, so prefer the epoch fields.
function eventTime(ev: Record<string, unknown>): string {
  const ms = Number(ev?.ts_epoch);
  if (ms > 1e12) return new Date(ms).toISOString();
  for (const k of ["ts_event", "ts"]) {
    const s = Number(ev?.[k]);
    if (s > 1e9 && s < 1e11) return new Date(s * 1000).toISOString();
  }
  const raw = String(ev?.date ?? ev?.date_event ?? "").trim();
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/);
  if (m) {
    // Interpret as Europe/Paris wall-clock time.
    const asUtc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Paris", timeZoneName: "shortOffset" })
      .formatToParts(new Date(asUtc)).find((p) => p.type === "timeZoneName")?.value ?? "GMT+1";
    const off = parts.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);
    const minutes = off ? (off[1] === "-" ? -1 : 1) * (Number(off[2]) * 60 + Number(off[3] ?? 0)) : 60;
    return new Date(asUtc - minutes * 60_000).toISOString();
  }
  const d = raw ? new Date(raw) : new Date();
  return isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

// Status shown to admins. Failures always win; otherwise the status only moves forward
// (sent -> delivered -> opened -> clicked), so a late "delivered" never hides an "opened".
const PROGRESS = ["sent", "deferred", "delivered", "opened", "clicked"];
const FAILURES: Record<string, string> = {
  hard_bounce: "hard_bounce", invalid_email: "invalid_email", soft_bounce: "soft_bounce",
  blocked: "blocked", spam: "spam", unsubscribed: "unsubscribed", error: "error",
};

// deno-lint-ignore no-explicit-any
async function updateMemberEmail(db: any, messageId: string, kind: string, at: string) {
  const { data: rows } = await db.from("member_emails").select("id, status").eq("brevo_message_id", messageId);
  for (const row of rows ?? []) {
    const patch: Record<string, unknown> = {};
    const step = kind === "click" ? "clicked" : kind === "request" ? "sent" : kind;
    if (step === "delivered") patch.delivered_at = at;
    if (step === "opened") patch.opened_at = at;
    if (step === "clicked") patch.clicked_at = at;
    if (FAILURES[kind]) {
      // A soft bounce or delay does not override an email that was delivered or read.
      if (!(kind === "soft_bounce" && PROGRESS.indexOf(row.status) >= 2)) {
        patch.status = FAILURES[kind];
        patch.status_at = at;
      }
    } else if (PROGRESS.includes(step) && !FAILURES[row.status] && PROGRESS.indexOf(step) > PROGRESS.indexOf(row.status)) {
      patch.status = step;
      patch.status_at = at;
    }
    if (Object.keys(patch).length) await db.from("member_emails").update(patch).eq("id", row.id);
  }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "POST only" });
  const token = new URL(req.url).searchParams.get("token") ?? "";
  if (!same(token, await webhookToken())) return json(401, { error: "unauthorized" });

  let payload: unknown;
  try { payload = await req.json(); } catch { return json(400, { error: "invalid json" }); }
  const events = (Array.isArray(payload) ? payload : [payload]) as Record<string, unknown>[];

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });

  let stored = 0;
  for (const ev of events) {
    const email = String(ev?.email ?? "").trim().toLowerCase();
    if (!email || !email.includes("@")) continue;
    const kind = normalise(String(ev?.event ?? ""));
    const at = eventTime(ev);

    const row: Record<string, unknown> = { email, last_event: kind, last_event_at: at };
    if (kind === "unsubscribed") row.unsubscribed_at = at;
    if (kind === "hard_bounce" || kind === "invalid_email") row.hard_bounced_at = at;
    if (kind === "spam") row.spam_reported_at = at;

    const { error } = await db.from("email_contacts").upsert(row, { onConflict: "email" });
    if (!error) stored++;

    // Per-email status in the admin activity log, matched by Brevo's message id.
    const messageId = String(ev?.["message-id"] ?? ev?.message_id ?? ev?.messageId ?? "").trim();
    if (messageId) await updateMemberEmail(db, messageId, kind, at);

    // Unsubscribing (or a spam report) removes the member from the directory and
    // lists them for admins. remove_member() ignores addresses it does not know.
    if (kind === "unsubscribed" || kind === "spam") {
      await db.rpc("remove_member", { _email: email, _reason: kind === "spam" ? "spam_report" : "unsubscribed" });
    }
  }
  // Always 200 for well-formed calls so Brevo does not retry forever.
  return json(200, { ok: true, stored });
});
