// Links a site account (Supabase Auth) to an Instagram professional account via
// "Instagram API with Unified Login" (a Facebook Login for Business configuration).
// The token stays server-side in public.instagram_links (RLS on, no policies).
// Secrets (Supabase → Edge Functions → Secrets):
//   IG_APP_ID, IG_APP_SECRET  — Meta app ID and secret (App settings → Basic)
//   IG_CONFIG_ID              — config_id from the "Login URL" of the Unified login configuration
// Deploy with verify_jwt = false: the user's token is checked below.
import { createClient } from "npm:@supabase/supabase-js@2";

const REDIRECT_URI = "https://mubarak.christmas/"; // must match "Redirect URL" in the Unified login configuration
const GRAPH = "https://graph.facebook.com/v27.0";
const APP_ID = Deno.env.get("IG_APP_ID") ?? "";
const APP_SECRET = Deno.env.get("IG_APP_SECRET") ?? "";
const CONFIG_ID = Deno.env.get("IG_CONFIG_ID") ?? "";
const MAX_VIDEO = 50 * 1024 * 1024; // keep in sync with the wall-videos bucket file_size_limit
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

async function fbJson(res: Response) {
  const j = await res.json().catch(() => ({}));
  if (!res.ok || j.error) throw new Error(j.error?.message || `facebook ${res.status}`);
  return j;
}
const get = (path: string, params: Record<string, string>) =>
  fetch(`${GRAPH}${path}?${new URLSearchParams(params)}`).then(fbJson);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  const body = await req.json().catch(() => ({}));
  const ready = !!(APP_ID && APP_SECRET && CONFIG_ID);

  if (body.action === "config") {
    const login_url = ready
      ? "https://www.facebook.com/dialog/oauth?" +
        new URLSearchParams({ client_id: APP_ID, config_id: CONFIG_ID, redirect_uri: REDIRECT_URI, response_type: "code" })
      : null;
    return json({ ready, login_url });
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
      if (!ready) return json({ error: "not_configured" }, 503);
      const code = String(body.code ?? "").replace(/#.*$/, "");
      if (!code) return json({ error: "no_code" }, 400);

      const tok = await get("/oauth/access_token", { client_id: APP_ID, client_secret: APP_SECRET, redirect_uri: REDIRECT_URI, code });
      const accounts = await get("/me/assigned_instagram_accounts", { fields: "id,username", access_token: tok.access_token });
      const acc = accounts.data?.[0];
      if (!acc) return json({ error: "no_instagram_account" }, 422);

      const { error } = await db.from("instagram_links").upsert({
        user_id: user.id,
        ig_user_id: String(acc.id),
        username: acc.username ?? null,
        access_token: tok.access_token,
        // shortcut: expiry/refresh of the system-user token is not handled, add the token-management API if links start dying
        expires_at: tok.expires_in ? new Date(Date.now() + tok.expires_in * 1000).toISOString() : null,
        updated_at: new Date().toISOString(),
      });
      if (error) throw error;
      return json({ connected: true, username: acc.username ?? null });
    }

    if (body.action === "media" || body.action === "post") {
      const { data: link } = await db.from("instagram_links").select("ig_user_id, access_token").eq("user_id", user.id).maybeSingle();
      if (!link) return json({ error: "not_connected" }, 409);
      const at = link.access_token;

      if (body.action === "media") {
        const list = await get(`/${link.ig_user_id}/media`, { fields: "id,media_type,media_url,thumbnail_url,caption,timestamp", limit: "50", access_token: at });
        const posts = (list.data ?? []).map((m: any) => ({
          id: m.id, video: m.media_type === "VIDEO", thumb: m.thumbnail_url ?? m.media_url ?? null, caption: m.caption ?? "", timestamp: m.timestamp,
        }));
        return json({ posts, videos: posts.filter((p: any) => p.video) }); // videos: for pages cached before photo support
      }

      // post: copy the photo/video into Storage (Instagram media_url links expire) and add a wall message.
      // A carousel posts its first item.
      const mediaId = String(body.media_id ?? "").replace(/\D/g, "");
      if (!mediaId) return json({ error: "no_media" }, 400);
      const m = await get(`/${mediaId}`, { fields: "id,media_type,media_url,caption,owner,children{media_type,media_url}", access_token: at });
      if (m.owner?.id && String(m.owner.id) !== link.ig_user_id) return json({ error: "not_yours" }, 403);
      const item = m.media_type === "CAROUSEL_ALBUM" ? m.children?.data?.[0] ?? {} : m;
      const isVideo = item.media_type === "VIDEO";
      console.log("post", mediaId, m.media_type, item.media_type, "media_url:", !!item.media_url);
      if (!["VIDEO", "IMAGE"].includes(item.media_type)) return json({ error: "unsupported" }, 400);
      // Meta omits media_url for posts flagged for copyright (video or music) and for some other posts
      if (!item.media_url) return json({ error: "no_file" }, 422);
      const vid = await fetch(item.media_url);
      if (!vid.ok) throw new Error(`video download ${vid.status}`);
      const blob = await vid.blob();
      if (blob.size > MAX_VIDEO) return json({ error: "too_big" }, 413);
      const path = `insta/${crypto.randomUUID()}.${isVideo ? "mp4" : "jpg"}`; // the wall picks <video> or <img> by extension
      const up = await db.storage.from("wall-videos").upload(path, blob, { contentType: isVideo ? "video/mp4" : "image/jpeg" });
      if (up.error) {
        if (/size|large/i.test(up.error.message)) return json({ error: "too_big" }, 413);
        throw up.error;
      }
      const meta = user.user_metadata ?? {};
      const text = String(body.text ?? m.caption ?? "").trim().slice(0, 1000);
      const { error } = await db.from("wall_messages").insert({
        name: String(meta.display_name || (user.email ?? "").split("@")[0]).slice(0, 60),
        text, video_path: path, user_id: user.id,
      });
      if (error) { await db.storage.from("wall-videos").remove([path]); throw error; }
      return json({ ok: true });
    }

    return json({ error: "unknown_action" }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: "failed", detail: String((e as Error).message ?? e) }, 502);
  }
});
