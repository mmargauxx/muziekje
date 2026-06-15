import { db } from "@/lib/db";
import { spotifyGet, paginate } from "@/lib/spotify/client";

// --- Loose Spotify response shapes (only the fields we use) ---
type SpArtist = { id: string; name: string };
type SpTrack = {
  id: string | null;
  name: string;
  duration_ms: number;
  artists: SpArtist[];
  album?: { name: string };
  external_ids?: { isrc?: string };
  is_local?: boolean;
};
type SpAlbum = {
  id: string;
  name: string;
  artists: SpArtist[];
  external_ids?: { upc?: string };
};
type SpPlaylist = {
  id: string;
  name: string;
  description: string;
};
// An entry in `/playlists/{id}/items`. NB: the track lives under `item`
// (not `track`), and `is_local` sits on the entry as well as the track.
type SpPlaylistItem = { is_local?: boolean; item: SpTrack | null };

const insertItem = db.prepare(`
  INSERT INTO items (kind, source, playlist_id, position, spotify_id, isrc, upc, title, artist, album, duration_ms, raw)
  VALUES (@kind, @source, @playlist_id, @position, @spotify_id, @isrc, @upc, @title, @artist, @album, @duration_ms, @raw)
`);

const artistNames = (a: SpArtist[]) => a.map((x) => x.name).join(", ");

export type ExtractSummary = {
  playlists: number;
  playlistTracks: number;
  liked: number;
  albums: number;
  artists: number;
};

/** Full re-extract: wipes prior local state and repopulates from Spotify. */
export async function extractAll(
  onProgress?: (msg: string) => void,
): Promise<ExtractSummary> {
  const log = (m: string) => onProgress?.(m);

  db.exec("DELETE FROM matches; DELETE FROM items; DELETE FROM playlists;");

  const summary: ExtractSummary = {
    playlists: 0,
    playlistTracks: 0,
    liked: 0,
    albums: 0,
    artists: 0,
  };

  const tx = db.transaction((rows: Record<string, unknown>[]) => {
    for (const r of rows) insertItem.run(r);
  });

  // 1) Liked songs
  log("Liked songs ophalen…");
  {
    let pos = 0;
    const batch: Record<string, unknown>[] = [];
    for await (const items of paginate<{ track: SpTrack | null }>("/me/tracks?limit=50")) {
      for (const it of items) {
        if (!it.track || it.track.is_local) continue;
        batch.push(trackRow(it.track, "liked", null, pos++));
      }
    }
    tx(batch);
    summary.liked = batch.length;
    log(`  ${summary.liked} liked songs`);
  }

  // 2) Saved albums
  log("Opgeslagen albums ophalen…");
  {
    const batch: Record<string, unknown>[] = [];
    let pos = 0;
    for await (const items of paginate<{ album: SpAlbum }>("/me/albums?limit=50")) {
      for (const it of items) {
        batch.push({
          kind: "album",
          source: "album",
          playlist_id: null,
          position: pos++,
          spotify_id: it.album.id,
          isrc: null,
          upc: it.album.external_ids?.upc ?? null,
          title: it.album.name,
          artist: artistNames(it.album.artists),
          album: it.album.name,
          duration_ms: null,
          raw: JSON.stringify(it.album),
        });
      }
    }
    tx(batch);
    summary.albums = batch.length;
    log(`  ${summary.albums} albums`);
  }

  // 3) Followed artists (cursor pagination under an `artists` envelope)
  log("Gevolgde artiesten ophalen…");
  {
    const batch: Record<string, unknown>[] = [];
    let pos = 0;
    let url: string | null = "/me/following?type=artist&limit=50";
    while (url) {
      const page: { artists: { items: SpArtist[]; next: string | null } } =
        await spotifyGet(url);
      for (const a of page.artists.items) {
        batch.push({
          kind: "artist",
          source: "artist",
          playlist_id: null,
          position: pos++,
          spotify_id: a.id,
          isrc: null,
          upc: null,
          title: a.name,
          artist: a.name,
          album: null,
          duration_ms: null,
          raw: JSON.stringify(a),
        });
      }
      url = page.artists.next;
    }
    tx(batch);
    summary.artists = batch.length;
    log(`  ${summary.artists} artiesten`);
  }

  // 4) Playlists + their tracks.
  // NB: Spotify now 403s `/playlists/{id}/tracks` for this app and omits the
  // `tracks` field from playlist objects. We read tracks from `/playlists/{id}/items`
  // instead, where each entry's track sits under `item` (not `track`). Each playlist
  // is isolated in a try/catch so one failure doesn't abort the whole extract, and
  // pages are committed as they arrive so a mid-pagination error keeps prior pages.
  log("Playlists ophalen…");
  const fields =
    "fields=next,items(is_local,item(id,name,duration_ms,is_local,artists(name),album(name),external_ids(isrc)))";
  for await (const pls of paginate<SpPlaylist | null>("/me/playlists?limit=50")) {
    for (const pl of pls) {
      // Spotify can return null entries (orphaned playlists).
      if (!pl) continue;
      summary.playlists++;

      let pos = 0;
      let count = 0;
      try {
        for await (const items of paginate<SpPlaylistItem>(
          `/playlists/${pl.id}/items?limit=100&${fields}`,
        )) {
          const batch: Record<string, unknown>[] = [];
          for (const it of items) {
            const track = it.item;
            if (!track || it.is_local || track.is_local) continue;
            batch.push(trackRow(track, "playlist", pl.id, pos++));
          }
          tx(batch);
          count += batch.length;
        }
      } catch (e) {
        log(`  ⚠️ playlist "${pl.name}" deels/niet opgehaald: ${(e as Error).message}`);
      }

      db.prepare(
        "INSERT OR REPLACE INTO playlists (spotify_id, name, description, track_count) VALUES (?,?,?,?)",
      ).run(pl.id, pl.name, pl.description ?? "", count);
      summary.playlistTracks += count;
      log(`  playlist "${pl.name}": ${count} tracks`);
    }
  }

  return summary;
}

function trackRow(
  t: SpTrack,
  source: "liked" | "playlist",
  playlistId: string | null,
  position: number,
): Record<string, unknown> {
  return {
    kind: "track",
    source,
    playlist_id: playlistId,
    position,
    spotify_id: t.id,
    isrc: t.external_ids?.isrc ?? null,
    upc: null,
    title: t.name,
    artist: artistNames(t.artists),
    album: t.album?.name ?? null,
    duration_ms: t.duration_ms,
    raw: null,
  };
}
