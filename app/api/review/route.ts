import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// List items that need human review: medium/low confidence + unmatched, that
// haven't been decided yet.
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const limit = Math.min(Number(searchParams.get("limit") ?? 100), 500);
  const offset = Number(searchParams.get("offset") ?? 0);

  const rows = db
    .prepare(
      `SELECT i.id, i.kind, i.source, i.title, i.artist, i.album, i.duration_ms, i.isrc,
              p.name AS playlist_name,
              m.status, m.score, m.method, m.qobuz_id, m.qobuz_title, m.qobuz_artist,
              m.candidates, m.decision
       FROM matches m
       JOIN items i ON i.id = m.item_id
       LEFT JOIN playlists p ON p.spotify_id = i.playlist_id
       WHERE m.status IN ('medium','low','unmatched') AND m.decision IS NULL
       ORDER BY (m.status='unmatched') DESC, m.score ASC
       LIMIT ? OFFSET ?`,
    )
    .all(limit, offset) as Record<string, unknown>[];

  const total = (
    db
      .prepare(
        "SELECT COUNT(*) n FROM matches WHERE status IN ('medium','low','unmatched') AND decision IS NULL",
      )
      .get() as { n: number }
  ).n;

  const items = rows.map((r) => ({
    ...r,
    candidates: JSON.parse((r.candidates as string) || "[]"),
  }));
  return NextResponse.json({ total, items });
}

const Body = z.object({
  item_id: z.number().int(),
  action: z.enum(["accept", "skip", "choose"]),
  qobuz_id: z.string().optional(),
  qobuz_title: z.string().optional(),
  qobuz_artist: z.string().optional(),
});

export async function POST(req: NextRequest) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Ongeldige invoer." }, { status: 400 });
  const b = parsed.data;

  if (b.action === "skip") {
    db.prepare("UPDATE matches SET decision='skipped' WHERE item_id=?").run(b.item_id);
  } else if (b.action === "accept") {
    // Accept the current best match — only valid if there is one.
    const m = db.prepare("SELECT qobuz_id FROM matches WHERE item_id=?").get(b.item_id) as
      | { qobuz_id: string | null }
      | undefined;
    if (!m?.qobuz_id) {
      return NextResponse.json({ error: "Geen match om te accepteren." }, { status: 400 });
    }
    db.prepare("UPDATE matches SET decision='accepted' WHERE item_id=?").run(b.item_id);
  } else {
    // choose a specific candidate
    if (!b.qobuz_id) return NextResponse.json({ error: "qobuz_id ontbreekt." }, { status: 400 });
    db.prepare(
      "UPDATE matches SET qobuz_id=?, qobuz_title=?, qobuz_artist=?, method='manual', status='medium', decision='accepted' WHERE item_id=?",
    ).run(b.qobuz_id, b.qobuz_title ?? null, b.qobuz_artist ?? null, b.item_id);
  }
  return NextResponse.json({ ok: true });
}
