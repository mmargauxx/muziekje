import { db } from "@/lib/db";
import { config } from "@/lib/config";
import {
  favorite,
  createPlaylist,
  addTracksToPlaylist,
} from "@/lib/qobuz/client";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type ApprovedItem = { item_id: number; qobuz_id: string; title: string; position: number };

// Approved = high-confidence auto matches + anything the user accepted in review,
// that has a Qobuz id and hasn't been applied yet.
function approved(where: string, params: unknown[] = []): ApprovedItem[] {
  return db
    .prepare(
      `SELECT m.item_id, m.qobuz_id, i.title, i.position
       FROM matches m JOIN items i ON i.id = m.item_id
       WHERE m.decision IN ('auto','accepted') AND m.qobuz_id IS NOT NULL
         AND m.applied = 0 AND ${where}
       ORDER BY i.position`,
    )
    .all(...params) as ApprovedItem[];
}

const markApplied = (ids: number[]) =>
  db
    .prepare(`UPDATE matches SET applied = 1, apply_error = NULL WHERE item_id IN (${ids.map(() => "?").join(",")})`)
    .run(...ids);

const markError = (ids: number[], err: string) =>
  db
    .prepare(`UPDATE matches SET apply_error = ? WHERE item_id IN (${ids.map(() => "?").join(",")})`)
    .run(err, ...ids);

async function applyFavorites(
  kind: "track" | "album" | "artist",
  rows: ApprovedItem[],
  log: (m: string) => void,
): Promise<void> {
  for (let i = 0; i < rows.length; i += 50) {
    const chunk = rows.slice(i, i + 50);
    try {
      await favorite(kind, chunk.map((r) => r.qobuz_id));
      markApplied(chunk.map((r) => r.item_id));
      log(`${kind}s: ${Math.min(i + 50, rows.length)}/${rows.length} toegevoegd`);
    } catch (e) {
      markError(chunk.map((r) => r.item_id), (e as Error).message);
      log(`Fout bij ${kind}-favorieten: ${(e as Error).message}`);
    }
    await sleep(config.qobuzWriteDelayMs);
  }
}

export type ApplyReport = {
  likedTracks: number;
  albums: number;
  artists: number;
  playlists: number;
  playlistTracks: number;
};

export async function applyAll(onProgress?: (msg: string) => void): Promise<ApplyReport> {
  const log = (m: string) => onProgress?.(m);
  const report: ApplyReport = {
    likedTracks: 0,
    albums: 0,
    artists: 0,
    playlists: 0,
    playlistTracks: 0,
  };

  // 1) Liked songs
  log("Liked songs toevoegen aan Qobuz favorieten…");
  const liked = approved("i.kind = 'track' AND i.source = 'liked'");
  await applyFavorites("track", liked, log);
  report.likedTracks = liked.length;

  // 2) Albums
  log("Albums toevoegen…");
  const albums = approved("i.kind = 'album'");
  await applyFavorites("album", albums, log);
  report.albums = albums.length;

  // 3) Artists
  log("Artiesten volgen…");
  const artists = approved("i.kind = 'artist'");
  await applyFavorites("artist", artists, log);
  report.artists = artists.length;

  // 4) Playlists (create once, add tracks in original order)
  const playlists = db
    .prepare("SELECT spotify_id, name, description, qobuz_playlist_id FROM playlists ORDER BY name")
    .all() as {
    spotify_id: string;
    name: string;
    description: string;
    qobuz_playlist_id: string | null;
  }[];

  for (const pl of playlists) {
    const tracks = approved("i.source = 'playlist' AND i.playlist_id = ?", [pl.spotify_id]);
    if (tracks.length === 0) continue;

    let qobuzId = pl.qobuz_playlist_id;
    if (!qobuzId) {
      try {
        qobuzId = await createPlaylist(pl.name, pl.description ?? "");
        db.prepare("UPDATE playlists SET qobuz_playlist_id = ? WHERE spotify_id = ?").run(
          qobuzId,
          pl.spotify_id,
        );
        report.playlists++;
        log(`Playlist "${pl.name}" aangemaakt`);
      } catch (e) {
        log(`Kon playlist "${pl.name}" niet aanmaken: ${(e as Error).message}`);
        continue;
      }
      await sleep(config.qobuzWriteDelayMs);
    }

    try {
      await addTracksToPlaylist(
        qobuzId,
        tracks.map((t) => t.qobuz_id),
      );
      markApplied(tracks.map((t) => t.item_id));
      db.prepare("UPDATE playlists SET applied = 1 WHERE spotify_id = ?").run(pl.spotify_id);
      report.playlistTracks += tracks.length;
      log(`Playlist "${pl.name}": ${tracks.length} tracks toegevoegd`);
    } catch (e) {
      markError(tracks.map((t) => t.item_id), (e as Error).message);
      log(`Fout bij playlist "${pl.name}": ${(e as Error).message}`);
    }
    await sleep(config.qobuzWriteDelayMs);
  }

  return report;
}
