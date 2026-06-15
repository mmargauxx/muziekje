import { createHash, randomBytes } from "node:crypto";
import { config, assertSpotifyConfigured } from "@/lib/config";
import { kvGet, kvSet, kvDelete } from "@/lib/db";

const AUTH_BASE = "https://accounts.spotify.com";
const API_BASE = "https://api.spotify.com/v1";

type Tokens = {
  access_token: string;
  refresh_token: string;
  expires_at: number; // epoch ms
};

// --- PKCE helpers ---

function base64url(buf: Buffer): string {
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function buildAuthUrl(): string {
  assertSpotifyConfigured();
  const verifier = base64url(randomBytes(64));
  const challenge = base64url(createHash("sha256").update(verifier).digest());
  const state = base64url(randomBytes(16));
  // Stash the verifier so the callback can complete the exchange.
  kvSet(`spotify_pkce:${state}`, { verifier, ts: Date.now() });

  const params = new URLSearchParams({
    response_type: "code",
    client_id: config.spotify.clientId,
    scope: config.spotify.scopes.join(" "),
    redirect_uri: config.spotify.redirectUri,
    state,
    code_challenge_method: "S256",
    code_challenge: challenge,
  });
  return `${AUTH_BASE}/authorize?${params.toString()}`;
}

export async function exchangeCode(code: string, state: string): Promise<void> {
  const pkce = kvGet<{ verifier: string }>(`spotify_pkce:${state}`);
  if (!pkce) throw new Error("Unknown or expired auth state. Try connecting again.");
  kvDelete(`spotify_pkce:${state}`);

  const res = await fetch(`${AUTH_BASE}/api/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: config.spotify.redirectUri,
      client_id: config.spotify.clientId,
      code_verifier: pkce.verifier,
    }),
  });
  if (!res.ok) throw new Error(`Spotify token exchange failed: ${res.status} ${await res.text()}`);
  storeTokens(await res.json());
}

function storeTokens(data: {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
}): void {
  const existing = kvGet<Tokens>("spotify_tokens");
  kvSet("spotify_tokens", {
    access_token: data.access_token,
    // Spotify does not always return a new refresh token on refresh.
    refresh_token: data.refresh_token ?? existing?.refresh_token ?? "",
    expires_at: Date.now() + data.expires_in * 1000,
  });
}

async function refresh(tokens: Tokens): Promise<Tokens> {
  const res = await fetch(`${AUTH_BASE}/api/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: tokens.refresh_token,
      client_id: config.spotify.clientId,
    }),
  });
  if (!res.ok) throw new Error(`Spotify token refresh failed: ${res.status} ${await res.text()}`);
  storeTokens(await res.json());
  return kvGet<Tokens>("spotify_tokens")!;
}

export function isSpotifyConnected(): boolean {
  return !!kvGet<Tokens>("spotify_tokens")?.refresh_token;
}

export function disconnectSpotify(): void {
  kvDelete("spotify_tokens");
}

async function accessToken(): Promise<string> {
  let tokens = kvGet<Tokens>("spotify_tokens");
  if (!tokens) throw new Error("Spotify is not connected.");
  // Refresh a minute before actual expiry.
  if (Date.now() > tokens.expires_at - 60_000) tokens = await refresh(tokens);
  return tokens.access_token;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Authorized GET that transparently handles 429 (Retry-After) and 5xx backoff. */
export async function spotifyGet<T>(pathOrUrl: string): Promise<T> {
  const url = pathOrUrl.startsWith("http") ? pathOrUrl : `${API_BASE}${pathOrUrl}`;
  for (let attempt = 0; ; attempt++) {
    const token = await accessToken();
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });

    if (res.status === 429) {
      const wait = Number(res.headers.get("retry-after") ?? "1") * 1000 + 250;
      await sleep(wait);
      continue;
    }
    if (res.status >= 500 && attempt < 4) {
      await sleep(500 * 2 ** attempt);
      continue;
    }
    if (!res.ok) throw new Error(`Spotify GET ${url} failed: ${res.status} ${await res.text()}`);
    return (await res.json()) as T;
  }
}

type Paged<T> = { items: T[]; next: string | null };

/** Walk a Spotify paging object to completion, yielding pages as they arrive. */
export async function* paginate<T>(firstPath: string): AsyncGenerator<T[]> {
  let url: string | null = firstPath;
  while (url) {
    const page: Paged<T> = await spotifyGet<Paged<T>>(url);
    yield page.items ?? [];
    url = page.next;
  }
}

export async function getCurrentUser(): Promise<{ display_name: string; id: string }> {
  return spotifyGet("/me");
}
