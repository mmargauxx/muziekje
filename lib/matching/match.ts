import stringSimilarity from "string-similarity";
import { db, type ItemRow } from "@/lib/db";
import { config } from "@/lib/config";
import {
  searchTracks,
  searchAlbums,
  searchArtists,
  type QobuzTrack,
  type QobuzAlbum,
  type QobuzArtist,
} from "@/lib/qobuz/client";

// --- text normalisation ---
function norm(s: string | null | undefined): string {
  return (s ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "") // strip diacritics
    .replace(/\(feat\.?[^)]*\)|\[feat\.?[^\]]*\]/g, "") // drop "(feat. X)"
    .replace(/\s*-\s*(remaster|remastered|deluxe|edition|version|mono|stereo)[^-]*$/i, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const dice = (a: string, b: string) =>
  a && b ? stringSimilarity.compareTwoStrings(a, b) : 0;

const firstArtist = (a: string | null) => (a ?? "").split(/[,&]/)[0].trim();

type Candidate = { id: string; title: string; artist: string; score: number };

function bucket(score: number): "high" | "medium" | "low" {
  if (score >= config.matching.autoAcceptScore) return "high";
  if (score >= config.matching.reviewFloor) return "medium";
  return "low";
}

// --- per-kind scoring ---

function scoreTrack(item: ItemRow, c: QobuzTrack): number {
  const titleSim = dice(norm(item.title), norm(c.title));
  const artistSim = dice(norm(firstArtist(item.artist)), norm(c.performer?.name));
  let score = 0.65 * titleSim + 0.35 * artistSim;
  if (item.duration_ms && c.duration) {
    const diff = Math.abs(item.duration_ms / 1000 - c.duration);
    if (diff > config.matching.durationToleranceSec) {
      score -= Math.min(0.12, (diff - config.matching.durationToleranceSec) / 200);
    }
  }
  return Math.max(0, Math.min(1, score));
}

function scoreAlbum(item: ItemRow, c: QobuzAlbum): number {
  const titleSim = dice(norm(item.title), norm(c.title));
  const artistSim = dice(norm(firstArtist(item.artist)), norm(c.artist?.name));
  return 0.6 * titleSim + 0.4 * artistSim;
}

const upsertMatch = db.prepare(`
  INSERT INTO matches (item_id, status, qobuz_id, qobuz_title, qobuz_artist, score, method, candidates, decision)
  VALUES (@item_id, @status, @qobuz_id, @qobuz_title, @qobuz_artist, @score, @method, @candidates, @decision)
  ON CONFLICT(item_id) DO UPDATE SET
    status=excluded.status, qobuz_id=excluded.qobuz_id, qobuz_title=excluded.qobuz_title,
    qobuz_artist=excluded.qobuz_artist, score=excluded.score, method=excluded.method,
    candidates=excluded.candidates, decision=excluded.decision, applied=0, apply_error=NULL
`);

async function matchOne(item: ItemRow): Promise<void> {
  let cands: Candidate[] = [];
  const method: "isrc" | "fuzzy" = "fuzzy";

  if (item.kind === "track") {
    // 1) ISRC-first — the reliable path.
    if (item.isrc) {
      const byIsrc = await searchTracks(item.isrc, 5);
      const exact = byIsrc.find(
        (t) => t.isrc && t.isrc.toUpperCase() === item.isrc!.toUpperCase(),
      );
      if (exact) {
        writeMatch(item, "high", "isrc", 1, exact.id.toString(), exact.title, exact.performer?.name, []);
        return;
      }
    }
    // 2) Fuzzy fallback.
    const results = await searchTracks(`${firstArtist(item.artist)} ${item.title}`, 10);
    cands = results
      .map((t) => ({
        id: t.id.toString(),
        title: t.title,
        artist: t.performer?.name ?? "",
        score: scoreTrack(item, t),
      }))
      .sort((a, b) => b.score - a.score);
  } else if (item.kind === "album") {
    const results = await searchAlbums(`${firstArtist(item.artist)} ${item.title}`, 10);
    cands = results
      .map((a) => ({
        id: a.id.toString(),
        title: a.title,
        artist: a.artist?.name ?? "",
        score: scoreAlbum(item, a),
      }))
      .sort((a, b) => b.score - a.score);
  } else {
    // artist
    const results = await searchArtists(item.title ?? "", 10);
    cands = results
      .map((a: QobuzArtist) => ({
        id: a.id.toString(),
        title: a.name,
        artist: a.name,
        score: dice(norm(item.title), norm(a.name)),
      }))
      .sort((a, b) => b.score - a.score);
  }

  const best = cands[0];
  if (!best) {
    writeMatch(item, "unmatched", method, 0, null, null, null, []);
    return;
  }
  const status = bucket(best.score);
  writeMatch(item, status, method, best.score, best.id, best.title, best.artist, cands.slice(0, 5));
}

function writeMatch(
  item: ItemRow,
  status: "high" | "medium" | "low" | "unmatched",
  method: "isrc" | "fuzzy",
  score: number,
  qobuzId: string | null,
  qobuzTitle: string | null | undefined,
  qobuzArtist: string | null | undefined,
  candidates: Candidate[],
): void {
  upsertMatch.run({
    item_id: item.id,
    status,
    qobuz_id: qobuzId,
    qobuz_title: qobuzTitle ?? null,
    qobuz_artist: qobuzArtist ?? null,
    score,
    method,
    candidates: JSON.stringify(candidates),
    // High-confidence matches are auto-approved; everything else awaits review.
    decision: status === "high" ? "auto" : null,
  });
}

export type MatchSummary = { total: number; high: number; medium: number; low: number; unmatched: number };

/** Match every item that doesn't yet have a match row. Resumable. */
export async function matchAll(
  onLog?: (msg: string) => void,
  onProgress?: (done: number, total: number, label?: string, item?: string) => void,
): Promise<MatchSummary> {
  const pending = db
    .prepare(
      "SELECT i.* FROM items i LEFT JOIN matches m ON m.item_id = i.id WHERE m.item_id IS NULL ORDER BY i.id",
    )
    .all() as ItemRow[];

  const total = pending.length;
  onProgress?.(0, total, "Matchen tegen Qobuz");

  // Process several items concurrently instead of one-at-a-time. The Qobuz client
  // already backs off on 429s (client.ts), so a small pool self-throttles while
  // running ~CONCURRENCY× faster than the old sequential loop. better-sqlite3 writes
  // are synchronous, so the per-item DB upserts can't race.
  const CONCURRENCY = Number(process.env.MATCH_CONCURRENCY ?? 6);
  let done = 0;
  let cursor = 0;

  async function worker() {
    while (cursor < pending.length) {
      const item = pending[cursor++];
      try {
        await matchOne(item);
      } catch (e) {
        writeMatch(item, "unmatched", "fuzzy", 0, null, null, null, []);
        onLog?.(`Fout bij matchen van "${item.title}": ${(e as Error).message}`);
      }
      onProgress?.(++done, total, "Matchen tegen Qobuz", item.title ?? undefined);
    }
  }

  await Promise.all(Array.from({ length: Math.max(1, CONCURRENCY) }, worker));

  return summarizeMatches();
}

export function summarizeMatches(): MatchSummary {
  const rows = db
    .prepare("SELECT status, COUNT(*) n FROM matches GROUP BY status")
    .all() as { status: string; n: number }[];
  const s: MatchSummary = { total: 0, high: 0, medium: 0, low: 0, unmatched: 0 };
  for (const r of rows) {
    s.total += r.n;
    (s as Record<string, number>)[r.status] = r.n;
  }
  return s;
}
