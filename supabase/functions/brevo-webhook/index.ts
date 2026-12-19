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
  return e || "unknown";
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
    const raw = ev?.date ?? ev?.date_event ?? ev?.ts_event;
    const when = typeof raw === "number" ? new Date(raw * 1000) : raw ? new Date(String(raw)) : new Date();
    const at = isNaN(when.getTime()) ? new Date().toISOString() : when.toISOString();

    const row: Record<string, unknown> = { email, last_event: kind, last_event_at: at };
    if (kind === "unsubscribed") row.unsubscribed_at = at;
    if (kind === "hard_bounce" || kind === "invalid_email") row.hard_bounced_at = at;
    if (kind === "spam") row.spam_reported_at = at;

    const { error } = await db.from("email_contacts").upsert(row, { onConflict: "email" });
    if (!error) stored++;

    // Unsubscribing (or a spam report) removes the member from the directory and
    // lists them for admins. remove_member() ignores addresses it does not know.
    if (kind === "unsubscribed" || kind === "spam") {
      await db.rpc("remove_member", { _email: email, _reason: kind === "spam" ? "spam_report" : "unsubscribed" });
    }
  }
  // Always 200 for well-formed calls so Brevo does not retry forever.
  return json(200, { ok: true, stored });
});
