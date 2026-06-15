import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isSpotifyConnected } from "@/lib/spotify/client";
import { isQobuzConnected, qobuzUser } from "@/lib/qobuz/client";
import { summarizeMatches } from "@/lib/matching/match";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const itemCount = (db.prepare("SELECT COUNT(*) n FROM items").get() as { n: number }).n;
  const byKind = db
    .prepare("SELECT kind, COUNT(*) n FROM items GROUP BY kind")
    .all() as { kind: string; n: number }[];
  const playlistCount = (
    db.prepare("SELECT COUNT(*) n FROM playlists").get() as { n: number }
  ).n;

  const matches = summarizeMatches();
  const needsReview = matches.medium + matches.low + matches.unmatched;
  const applied = (
    db.prepare("SELECT COUNT(*) n FROM matches WHERE applied = 1").get() as { n: number }
  ).n;
  const failed = (
    db.prepare("SELECT COUNT(*) n FROM matches WHERE apply_error IS NOT NULL").get() as {
      n: number;
    }
  ).n;

  const kinds: Record<string, number> = {};
  for (const k of byKind) kinds[k.kind] = k.n;

  return NextResponse.json({
    spotify: { connected: isSpotifyConnected() },
    qobuz: { connected: isQobuzConnected(), user: qobuzUser() },
    library: { total: itemCount, kinds, playlists: playlistCount },
    matches,
    needsReview,
    applied,
    failed,
  });
}
