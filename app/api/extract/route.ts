import { streamProgress } from "@/lib/stream";
import { extractAll } from "@/lib/spotify/extract";
import { isSpotifyConnected } from "@/lib/spotify/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST() {
  if (!isSpotifyConnected()) {
    return Response.json({ error: "Spotify is niet verbonden." }, { status: 400 });
  }
  return streamProgress((send) => extractAll(send));
}
