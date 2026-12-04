// Links a site account (Supabase Auth) to an Instagram professional account
// via "Instagram API with Instagram Login". Tokens stay server-side in
// public.instagram_links (RLS on, no policies: only this function can read it).
// Secrets to set in Supabase → Edge Functions → Secrets: IG_APP_ID, IG_APP_SECRET.
// Deploy with verify_jwt = false: the user's token is checked below.
import { createClient } from "npm:@supabase/supabase-js@2";

const REDIRECT_URI = "https://mubarak.christmas/"; // must match "Valid OAuth Redirect URIs" in the Meta app
const IG_APP_ID = Deno.env.get("IG_APP_ID") ?? "";
const IG_APP_SECRET = Deno.env.get("IG_APP_SECRET") ?? "";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

// Instagram wraps some responses in {data:[...]} and not others; accept both.
const unwrap = (j: any) => (Array.isArray(j?.data) ? j.data[0] : j) ?? {};

async function igJson(res: Response) {
  const j = await res.json().catch(() => ({}));
  if (!res.ok || j.error || j.error_type) throw new Error(j.error_message || j.error?.message || `instagram ${res.status}`);
  return unwrap(j);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  const body = await req.json().catch(() => ({}));

  if (body.action === "config") {
    return json({ app_id: IG_APP_ID, redirect_uri: REDIRECT_URI, ready: !!(IG_APP_ID && IG_APP_SECRET) });
  }

  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: auth } = token ? await db.auth.getUser(token) : { data: { user: null } };
  const user = auth?.user;
  if (!user) return json({ error: "not_logged_in" }, 401);

  try {
    if (body.action === "status") {
      const { data } = await db.from("instagram_links").select("username, expires_at").eq("user_id", user.id).maybeSingle();
      return json({ connected: !!data, username: data?.username ?? null, expires_at: data?.expires_at ?? null });
    }

    if (body.action === "disconnect") {
      const { error } = await db.from("instagram_links").delete().eq("user_id", user.id);
      if (error) throw error;
      return json({ connected: false });
    }

    if (body.action === "connect") {
      if (!IG_APP_ID || !IG_APP_SECRET) return json({ error: "not_configured" }, 503);
      const code = String(body.code ?? "").replace(/#_$/, "");
      if (!code) return json({ error: "no_code" }, 400);

      const form = new FormData();
      form.set("client_id", IG_APP_ID);
      form.set("client_secret", IG_APP_SECRET);
      form.set("grant_type", "authorization_code");
      form.set("redirect_uri", REDIRECT_URI);
      form.set("code", code);
      const short = await igJson(await fetch("https://api.instagram.com/oauth/access_token", { method: "POST", body: form }));

      const longUrl = new URL("https://graph.instagram.com/access_token");
      longUrl.search = new URLSearchParams({ grant_type: "ig_exchange_token", client_secret: IG_APP_SECRET, access_token: short.access_token }).toString();
      const long = await igJson(await fetch(longUrl));

      const meUrl = new URL("https://graph.instagram.com/me");
      meUrl.search = new URLSearchParams({ fields: "user_id,username", access_token: long.access_token }).toString();
      const me = await igJson(await fetch(meUrl));

      const { error } = await db.from("instagram_links").upsert({
        user_id: user.id,
        ig_user_id: String(me.user_id ?? short.user_id),
        username: me.username ?? null,
        access_token: long.access_token,
        expires_at: new Date(Date.now() + (long.expires_in ?? 5184000) * 1000).toISOString(),
        updated_at: new Date().toISOString(),
      });
      if (error) throw error;
      return json({ connected: true, username: me.username ?? null });
    }

    return json({ error: "unknown_action" }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: "failed", detail: String((e as Error).message ?? e) }, 502);
  }
});
