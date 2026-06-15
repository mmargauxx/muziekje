import { createHash } from "node:crypto";
import { kvGet, kvSet, kvDelete } from "@/lib/db";
import { getAppId } from "@/lib/qobuz/bootstrap";

const API_BASE = "https://www.qobuz.com/api.json/0.2";

type Auth = { token: string; userId: number; displayName: string };

const md5 = (s: string) => createHash("md5").update(s).digest("hex");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function authState(): Auth | null {
  return kvGet<Auth>("qobuz_auth");
}

export function isQobuzConnected(): boolean {
  return !!authState()?.token;
}

export function disconnectQobuz(): void {
  kvDelete("qobuz_auth");
}

export function qobuzUser(): string | null {
  return authState()?.displayName ?? null;
}

/** Core request. GET for reads, POST for writes; params go in the query string. */
async function call<T>(
  endpoint: string,
  params: Record<string, string | number | undefined>,
  method: "GET" | "POST" = "GET",
): Promise<T> {
  const appId = await getAppId();
  const auth = authState();

  const qs = new URLSearchParams();
  qs.set("app_id", appId);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== "") qs.set(k, String(v));
  }

  const headers: Record<string, string> = { "X-App-Id": appId };
  if (auth?.token) headers["X-User-Auth-Token"] = auth.token;

  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${API_BASE}/${endpoint}?${qs.toString()}`, { method, headers });

    if (res.status === 429 && attempt < 5) {
      await sleep(1000 * (attempt + 1));
      continue;
    }
    if (res.status >= 500 && attempt < 4) {
      await sleep(500 * 2 ** attempt);
      continue;
    }
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`Qobuz ${endpoint} failed: ${res.status} ${text}`);
    }
    return JSON.parse(text) as T;
  }
}

// --- Auth ---

export async function login(email: string, password: string): Promise<Auth> {
  // Qobuz expects the password as an MD5 hash.
  const data = await call<{
    user_auth_token?: string;
    user?: { id: number; display_name: string };
    message?: string;
  }>("user/login", { email, password: md5(password) }, "POST");

  if (!data.user_auth_token || !data.user) {
    throw new Error(`Qobuz login mislukt: ${data.message ?? "geen token ontvangen"}`);
  }
  const auth: Auth = {
    token: data.user_auth_token,
    userId: data.user.id,
    displayName: data.user.display_name,
  };
  kvSet("qobuz_auth", auth);
  return auth;
}

// --- Search ---

export type QobuzTrack = {
  id: number;
  title: string;
  duration: number;
  isrc?: string;
  performer?: { name: string };
  album?: { title: string };
};
export type QobuzAlbum = { id: string; title: string; artist?: { name: string } };
export type QobuzArtist = { id: number; name: string };

export async function searchTracks(query: string, limit = 10): Promise<QobuzTrack[]> {
  const r = await call<{ tracks?: { items?: QobuzTrack[] } }>("track/search", {
    query,
    limit,
  });
  return r.tracks?.items ?? [];
}

export async function searchAlbums(query: string, limit = 10): Promise<QobuzAlbum[]> {
  const r = await call<{ albums?: { items?: QobuzAlbum[] } }>("album/search", {
    query,
    limit,
  });
  return r.albums?.items ?? [];
}

export async function searchArtists(query: string, limit = 10): Promise<QobuzArtist[]> {
  const r = await call<{ artists?: { items?: QobuzArtist[] } }>("artist/search", {
    query,
    limit,
  });
  return r.artists?.items ?? [];
}

// --- Writes (favorites + playlists) ---

export async function favorite(
  kind: "track" | "album" | "artist",
  ids: string[],
): Promise<void> {
  if (ids.length === 0) return;
  const param =
    kind === "track" ? "track_ids" : kind === "album" ? "album_ids" : "artist_ids";
  await call("favorite/create", { [param]: ids.join(",") }, "POST");
}

export async function createPlaylist(
  name: string,
  description = "",
): Promise<string> {
  const r = await call<{ id: number | string }>(
    "playlist/create",
    { name, description, is_public: "false", is_collaborative: "false" },
    "POST",
  );
  return String(r.id);
}

export async function addTracksToPlaylist(
  playlistId: string,
  trackIds: string[],
): Promise<void> {
  if (trackIds.length === 0) return;
  // Qobuz caps batch sizes; chunk to be safe and preserve order.
  for (let i = 0; i < trackIds.length; i += 50) {
    const chunk = trackIds.slice(i, i + 50);
    await call(
      "playlist/addTracks",
      { playlist_id: playlistId, track_ids: chunk.join(","), no_duplicate: "false" },
      "POST",
    );
    await sleep(200);
  }
}
