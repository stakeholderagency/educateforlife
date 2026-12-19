// Account actions for the signed-in member.
//
//   POST { action: "sync_email" }
//        Called by the site after sign-in. If the member's login email changed since
//        Supabase last recorded it in email_contacts, the Brevo contact is renamed to
//        the new address and email_contacts follows. 200 { changed: boolean }
//   POST { action: "delete_account", confirm: true }
//        Records the member in removed_members ('account_deleted'), deletes their Brevo
//        contact and email status, then deletes the account (profile and member data
//        cascade). Admins cannot delete themselves here. 200 { deleted: true }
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

    // Brevo: rename the contact; if the new address already exists there, keep both.
    const res = await brevo(`/contacts/${encodeURIComponent(old)}?identifierType=email_id`, {
      method: "PUT",
      body: JSON.stringify({ attributes: { EMAIL: email } }),
    });
    const brevoError = !res ? "brevo unreachable" : res.ok || res.status === 404 ? null : `brevo rename ${res.status}`;

    const { data: existing } = await db.from("email_contacts").select("email").eq("email", email).maybeSingle();
    if (existing) {
      await db.from("email_contacts").update({ user_id: user.id }).eq("email", email);
      await db.from("email_contacts").delete().eq("email", old);
    } else {
      await db.from("email_contacts").update({ email }).eq("email", old);
    }
    await db.from("email_contacts").update({
      brevo_sync_error: brevoError, ...(brevoError ? {} : { brevo_synced_at: new Date().toISOString() }),
    }).eq("email", email);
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

  return fail(400, "bad_request", "Unknown action");
});
