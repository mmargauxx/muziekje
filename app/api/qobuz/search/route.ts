import { NextRequest, NextResponse } from "next/server";
import { searchTracks, searchAlbums, searchArtists } from "@/lib/qobuz/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const q = searchParams.get("q") ?? "";
  const kind = (searchParams.get("kind") ?? "track") as "track" | "album" | "artist";
  if (!q.trim()) return NextResponse.json({ items: [] });

  try {
    let items: { id: string; title: string; artist: string }[];
    if (kind === "track") {
      items = (await searchTracks(q, 10)).map((t) => ({
        id: t.id.toString(),
        title: t.title,
        artist: t.performer?.name ?? "",
      }));
    } else if (kind === "album") {
      items = (await searchAlbums(q, 10)).map((a) => ({
        id: a.id.toString(),
        title: a.title,
        artist: a.artist?.name ?? "",
      }));
    } else {
      items = (await searchArtists(q, 10)).map((a) => ({
        id: a.id.toString(),
        title: a.name,
        artist: a.name,
      }));
    }
    return NextResponse.json({ items });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
