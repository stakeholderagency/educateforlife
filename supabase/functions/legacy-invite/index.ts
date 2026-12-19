// Legacy member invitations: an admin emails a legacy member (through Brevo) a
// personal link that activates their account on the new platform.
//
//   POST { action: "send", legacy_member_id, subject, body }        admin only
//        body is plain text; {{activation_link}} marks where the link goes.
//        200 { ok, invitation_id, sent_at }
//   POST { action: "lookup", token }                                 public
//        200 { status: valid | expired | revoked | activated | invalid, first_name? }
//   POST { action: "activate", token }                               public
//        200 { email, token_hash }  -> client: auth.verifyOtp({ token_hash, type: "magiclink" })
//   4xx  { error, code }
//
// Secrets: BREVO_API_KEY (required), BREVO_SENDER_EMAIL, BREVO_SENDER_NAME, SITE_URL.
// Tokens are 32 random bytes; only their SHA-256 hash is stored. Nothing secret is logged.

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

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

async function sha256(text: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Plain text from the admin's editor -> simple, mail-client-safe HTML.
function toHtml(body: string, link: string) {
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
    `</div></body></html>`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return fail(405, "bad_request", "POST only");

  let input: Record<string, unknown>;
  try { input = await req.json(); } catch { return fail(400, "bad_request", "Invalid JSON"); }

  const url = Deno.env.get("SUPABASE_URL")!;
  const db = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const action = input.action;

  // ---- send (admin) --------------------------------------------------------
  if (action === "send") {
    const caller = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: u } = await caller.auth.getUser();
    const adminId = u?.user?.id;
    if (!adminId) return fail(401, "not_authenticated", "Sign in first");
    const { data: role } = await db.from("user_roles").select("role").eq("user_id", adminId).eq("role", "admin").maybeSingle();
    if (!role) return fail(403, "forbidden", "Admins only");

    const legacyId = String(input.legacy_member_id ?? "");
    const subject = String(input.subject ?? "").trim();
    let body = String(input.body ?? "").replace(/\r\n/g, "\n");
    if (!UUID.test(legacyId)) return fail(400, "bad_request", "legacy_member_id must be a uuid");
    if (subject.length < 3 || subject.length > 200) return fail(400, "bad_request", "Subject must be 3-200 characters");
    if (body.trim().length < 10 || body.length > 10_000) return fail(400, "bad_request", "Message must be 10-10000 characters");
    if (!body.includes(LINK_MARK)) body = `${body.trimEnd()}\n\n${LINK_MARK}`;

    const apiKey = Deno.env.get("BREVO_API_KEY");
    if (!apiKey) return fail(500, "not_configured", "Brevo is not configured");

    const { data: l } = await db.from("legacy_members")
      .select("id, email, first_name, last_name, display_name").eq("id", legacyId).maybeSingle();
    if (!l) return fail(404, "not_found", "Legacy member not found (maybe already activated)");
    if (!l.email) return fail(400, "no_email", "This legacy member has no email address");
    const name = l.display_name || [l.first_name, l.last_name].filter(Boolean).join(" ") || null;

    const token = b64url(crypto.getRandomValues(new Uint8Array(32)));
    const site = (Deno.env.get("SITE_URL") ?? "https://www.educatefor.life").replace(/\/$/, "");
    const link = `${site}/legacy/activate?token=${token}`;

    const { data: inv, error: insErr } = await db.from("legacy_invitations").insert({
      legacy_member_id: l.id, email: l.email, member_name: name,
      token_hash: await sha256(token), subject, body, sent_by: adminId,
    }).select("id, sent_at").single();
    if (insErr || !inv) return fail(500, "db_error", "Could not record the invitation");

    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 15_000);
    let res: Response;
    try {
      res = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: { "api-key": apiKey, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          sender: {
            email: Deno.env.get("BREVO_SENDER_EMAIL") ?? "lars@educatefor.life",
            name: Deno.env.get("BREVO_SENDER_NAME") ?? "Educatefor.Life",
          },
          to: [{ email: l.email, ...(name ? { name } : {}) }],
          subject,
          htmlContent: toHtml(body, link),
          textContent: body.replaceAll(LINK_MARK, link),
          tags: ["legacy-invite"],
        }),
        signal: ctl.signal,
      });
    } catch {
      await db.from("legacy_invitations").delete().eq("id", inv.id);
      return fail(502, "brevo_error", "Could not reach Brevo");
    } finally {
      clearTimeout(t);
    }
    if (!res.ok) {
      await db.from("legacy_invitations").delete().eq("id", inv.id);
      let detail = "";
      try { detail = String((await res.json())?.message ?? ""); } catch { /* ignore */ }
      return fail(502, "brevo_error", `Brevo refused the email (${res.status})${detail ? `: ${detail}` : ""}`);
    }
    let messageId: string | null = null;
    try { messageId = (await res.json())?.messageId ?? null; } catch { /* ignore */ }

    // The newest invite is the only one that works.
    await db.from("legacy_invitations").update({ brevo_message_id: messageId }).eq("id", inv.id);
    await db.from("legacy_invitations").update({ revoked_at: new Date().toISOString() })
      .eq("legacy_member_id", l.id).neq("id", inv.id).is("accepted_at", null).is("revoked_at", null);

    return json(200, { ok: true, invitation_id: inv.id, sent_at: inv.sent_at });
  }

  // ---- lookup / activate (public, by token) --------------------------------
  if (action !== "lookup" && action !== "activate") return fail(400, "bad_request", "Unknown action");
  const token = String(input.token ?? "");
  if (!TOKEN.test(token)) return json(200, { status: "invalid" });

  const { data: inv } = await db.from("legacy_invitations")
    .select("id, email, member_name, expires_at, revoked_at, accepted_at, legacy_member_id")
    .eq("token_hash", await sha256(token)).maybeSingle();
  if (!inv) return json(200, { status: "invalid" });
  const status = inv.accepted_at ? "activated"
    : inv.revoked_at ? "revoked"
    : new Date(inv.expires_at) < new Date() ? "expired"
    : "valid";

  let firstName: string | null = null;
  if (inv.legacy_member_id) {
    const { data: l } = await db.from("legacy_members").select("first_name").eq("id", inv.legacy_member_id).maybeSingle();
    firstName = l?.first_name ?? null;
  }
  firstName = firstName ?? inv.member_name?.split(" ")[0] ?? null;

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

  return json(200, { status: "activated_now", email: inv.email, token_hash: link.properties.hashed_token });
});
