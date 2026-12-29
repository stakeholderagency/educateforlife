// Account actions for the signed-in member, and email changes by admins.
//
//   POST { action: "sync_email" }
//        Called by the site after sign-in. If the member's login email changed since
//        Supabase last recorded it in email_contacts, the Brevo contact is renamed to
//        the new address and email_contacts follows. 200 { changed: boolean }
//   POST { action: "delete_account", confirm: true }
//        Records the member in removed_members ('account_deleted'), deletes their Brevo
//        contact and email status, then deletes the account (profile and member data
//        cascade). Admins cannot delete themselves here. 200 { deleted: true }
//   POST { action: "admin_set_email", email, user_id | legacy_member_id }     admin only
//        Changes a member's email address at once (no confirmation email). For an account
//        it is the address they sign in with; for a legacy member it is where the next
//        invite goes, and open invites stop working. email_contacts and Brevo follow.
//        200 { changed: boolean, email }
//   4xx  { error, code }

import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const fail = (status: number, code: string, error: string) => json(status, { error, code });

async function brevo(path: string, init: RequestInit = {}): Promise<Response | null> {
  const key = Deno.env.get("BREVO_API_KEY");
  if (!key) return null;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 10_000);
  try {
    return await fetch(`https://api.brevo.com/v3${path}`, {
      ...init,
      headers: { "api-key": key, "Content-Type": "application/json", Accept: "application/json" },
      signal: ctl.signal,
    });
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// A member's address changed: rename the Brevo contact and move the email status along.
// An unsubscribe belongs to the person, so it is kept; a bounce belongs to the old address.
// deno-lint-ignore no-explicit-any
async function moveContact(db: any, old: string, email: string, owner: { user_id: string } | { legacy_member_id: string }) {
  const { data: from } = await db.from("email_contacts").select("unsubscribed_at, spam_reported_at").eq("email", old).maybeSingle();
  if (!from) return;

  // If the new address already exists in Brevo, both contacts are kept there.
  const res = await brevo(`/contacts/${encodeURIComponent(old)}?identifierType=email_id`, {
    method: "PUT",
    body: JSON.stringify({ attributes: { EMAIL: email } }),
  });
  const brevoError = !res ? "brevo unreachable" : res.ok || res.status === 404 ? null : `brevo rename ${res.status}`;

  const { data: existing } = await db.from("email_contacts").select("email").eq("email", email).maybeSingle();
  if (existing) {
    await db.from("email_contacts").update({
      ...owner,
      ...(from.unsubscribed_at ? { unsubscribed_at: from.unsubscribed_at } : {}),
      ...(from.spam_reported_at ? { spam_reported_at: from.spam_reported_at } : {}),
    }).eq("email", email);
    await db.from("email_contacts").delete().eq("email", old);
  } else {
    await db.from("email_contacts").update({ ...owner, email, hard_bounced_at: null }).eq("email", old);
  }
  await db.from("email_contacts").update({
    brevo_sync_error: brevoError, ...(brevoError ? {} : { brevo_synced_at: new Date().toISOString() }),
  }).eq("email", email);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return fail(405, "bad_request", "POST only");

  const url = Deno.env.get("SUPABASE_URL")!;
  const caller = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: u } = await caller.auth.getUser();
  const user = u?.user;
  if (!user?.id || !user.email) return fail(401, "not_authenticated", "Sign in first");
  const email = user.email.trim().toLowerCase();

  let input: Record<string, unknown>;
  try { input = await req.json(); } catch { return fail(400, "bad_request", "Invalid JSON"); }
  const db = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  // ---- sync_email -------------------------------------------------------------
  if (input.action === "sync_email") {
    const { data: rows } = await db.from("email_contacts").select("email").eq("user_id", user.id);
    const old = (rows ?? []).map((r: { email: string }) => r.email).find((e: string) => e !== email);
    if (!old) return json(200, { changed: false });

    await moveContact(db, old, email, { user_id: user.id });
    return json(200, { changed: true });
  }

  // ---- delete_account ---------------------------------------------------------
  if (input.action === "delete_account") {
    if (input.confirm !== true) return fail(400, "bad_request", "Confirmation missing");
    const { data: admin } = await db.from("user_roles").select("role").eq("user_id", user.id).eq("role", "admin").maybeSingle();
    if (admin) return fail(403, "forbidden", "Admin accounts can't be deleted here. Ask another admin.");

    const { error: remErr } = await db.rpc("remove_member", { _email: email, _reason: "account_deleted" });
    if (remErr) return fail(500, "db_error", "Could not delete the account");

    await brevo(`/contacts/${encodeURIComponent(email)}?identifierType=email_id`, { method: "DELETE" });
    await db.from("email_contacts").delete().eq("user_id", user.id);
    await db.from("email_contacts").delete().eq("email", email);

    const { error: delErr } = await db.auth.admin.deleteUser(user.id);
    if (delErr) return fail(500, "auth_error", "Could not delete the account");
    return json(200, { deleted: true });
  }

  // ---- admin_set_email --------------------------------------------------------
  if (input.action === "admin_set_email") {
    const { data: admin } = await db.from("user_roles").select("role").eq("user_id", user.id).eq("role", "admin").maybeSingle();
    if (!admin) return fail(403, "forbidden", "Admins only");
    const next = String(input.email ?? "").trim().toLowerCase();
    if (next.length > 254 || !EMAIL.test(next)) return fail(400, "invalid_email", "Please enter a valid email address.");
    const userId = String(input.user_id ?? "");
    const legacyId = String(input.legacy_member_id ?? "");

    if (UUID.test(userId)) {
      const { data: target } = await db.auth.admin.getUserById(userId);
      if (!target?.user) return fail(404, "not_found", "This member no longer has an account.");
      const old = (target.user.email ?? "").toLowerCase();
      if (old === next) return json(200, { changed: false, email: next });
      const { data: taken } = await db.rpc("user_id_by_email", { _email: next });
      if (taken) return fail(409, "email_taken", "Another member already signs in with this email address.");
      const { error } = await db.auth.admin.updateUserById(userId, { email: next, email_confirm: true });
      if (error) return fail(500, "auth_error", "The email address could not be changed.");
      if (old) await moveContact(db, old, next, { user_id: userId });
      return json(200, { changed: true, email: next });
    }

    if (UUID.test(legacyId)) {
      const { data: l } = await db.from("legacy_members").select("email").eq("id", legacyId).maybeSingle();
      const { data: result, error } = await db.rpc("set_legacy_email", { _legacy_id: legacyId, _email: next });
      if (error) return fail(500, "db_error", "The email address could not be changed.");
      if (result === "not_found") return fail(404, "not_found", "This legacy member is no longer in the directory.");
      if (result === "has_account") return fail(409, "email_taken", "A member with an account already uses this email address.");
      if (result === "used_by_legacy") return fail(409, "email_taken", "Another legacy member already has this email address.");
      const old = String(l?.email ?? "").trim().toLowerCase();
      if (result === "changed" && old) await moveContact(db, old, next, { legacy_member_id: legacyId });
      return json(200, { changed: result === "changed", email: next });
    }
    return fail(400, "bad_request", "user_id or legacy_member_id is required");
  }

  return fail(400, "bad_request", "Unknown action");
});
