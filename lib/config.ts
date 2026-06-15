// Central config read from environment. All local-only — nothing is sent anywhere
// except the official Spotify API and the Qobuz API.

export const config = {
  spotify: {
    clientId: process.env.SPOTIFY_CLIENT_ID ?? "",
    // Redirect must EXACTLY match what's registered in the Spotify dashboard.
    redirectUri:
      process.env.SPOTIFY_REDIRECT_URI ??
      "http://127.0.0.1:3000/api/auth/spotify/callback",
    scopes: [
      "playlist-read-private",
      "playlist-read-collaborative",
      "user-library-read",
      "user-follow-read",
    ],
  },
  // Throttle between write calls to Qobuz to stay friendly with rate limits (ms).
  qobuzWriteDelayMs: Number(process.env.QOBUZ_WRITE_DELAY_MS ?? 350),
  // Confidence thresholds for the matcher (0..1 similarity).
  matching: {
    autoAcceptScore: 0.9, // fuzzy score at/above this is treated as "high"
    reviewFloor: 0.55, // below this we consider it "low"/unmatched
    durationToleranceSec: 4,
  },
} as const;

export function assertSpotifyConfigured() {
  if (!config.spotify.clientId) {
    throw new Error(
      "SPOTIFY_CLIENT_ID is not set. Copy .env.local.example to .env.local and fill it in.",
    );
  }
}
