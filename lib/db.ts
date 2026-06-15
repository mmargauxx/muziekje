import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

// Single shared connection. better-sqlite3 is synchronous, which is ideal here:
// a local single-user tool with no concurrency to speak of.
const DATA_DIR = join(process.cwd(), "data");
mkdirSync(DATA_DIR, { recursive: true });

const g = globalThis as unknown as { __muziekjeDb?: Database.Database };

const SCHEMA = /* sql */ `
CREATE TABLE IF NOT EXISTS kv (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS playlists (
  spotify_id        TEXT PRIMARY KEY,
  name              TEXT,
  description       TEXT,
  track_count       INTEGER,
  qobuz_playlist_id TEXT,
  applied           INTEGER NOT NULL DEFAULT 0
);

-- One row per (thing, destination). The same track can appear both as a liked
-- song and inside a playlist; each gets its own row so it migrates to the right
-- place. 'kind' is what to create in Qobuz; 'source' is where it came from.
CREATE TABLE IF NOT EXISTS items (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  kind        TEXT NOT NULL,        -- 'track' | 'album' | 'artist'
  source      TEXT NOT NULL,        -- 'liked' | 'album' | 'artist' | 'playlist'
  playlist_id TEXT,                 -- set when source='playlist'
  position    INTEGER NOT NULL DEFAULT 0,
  spotify_id  TEXT,
  isrc        TEXT,
  upc         TEXT,
  title       TEXT,
  artist      TEXT,
  album       TEXT,
  duration_ms INTEGER,
  raw         TEXT
);
CREATE INDEX IF NOT EXISTS items_kind ON items(kind);
CREATE INDEX IF NOT EXISTS items_playlist ON items(playlist_id);

CREATE TABLE IF NOT EXISTS matches (
  item_id      INTEGER PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
  status       TEXT NOT NULL,       -- 'high' | 'medium' | 'low' | 'unmatched'
  qobuz_id     TEXT,
  qobuz_title  TEXT,
  qobuz_artist TEXT,
  score        REAL,
  method       TEXT,                -- 'isrc' | 'fuzzy' | 'manual'
  candidates   TEXT,                -- JSON array of alternatives for review
  decision     TEXT,                -- 'auto' | 'accepted' | 'skipped'
  applied      INTEGER NOT NULL DEFAULT 0,
  apply_error  TEXT
);
`;

function open(): Database.Database {
  const conn = new Database(join(DATA_DIR, "migration.db"));
  conn.pragma("journal_mode = WAL");
  conn.exec(SCHEMA);
  return conn;
}

export const db: Database.Database = g.__muziekjeDb ?? (g.__muziekjeDb = open());

// --- key/value helpers (tokens, credentials, run state) ---

export function kvSet(key: string, value: unknown): void {
  db.prepare(
    "INSERT INTO kv(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
  ).run(key, JSON.stringify(value));
}

export function kvGet<T>(key: string): T | null {
  const row = db.prepare("SELECT value FROM kv WHERE key=?").get(key) as
    | { value: string }
    | undefined;
  return row ? (JSON.parse(row.value) as T) : null;
}

export function kvDelete(key: string): void {
  db.prepare("DELETE FROM kv WHERE key=?").run(key);
}

export type ItemRow = {
  id: number;
  kind: "track" | "album" | "artist";
  source: "liked" | "album" | "artist" | "playlist";
  playlist_id: string | null;
  position: number;
  spotify_id: string | null;
  isrc: string | null;
  upc: string | null;
  title: string | null;
  artist: string | null;
  album: string | null;
  duration_ms: number | null;
  raw: string | null;
};

export type MatchRow = {
  item_id: number;
  status: "high" | "medium" | "low" | "unmatched";
  qobuz_id: string | null;
  qobuz_title: string | null;
  qobuz_artist: string | null;
  score: number | null;
  method: "isrc" | "fuzzy" | "manual" | null;
  candidates: string | null;
  decision: "auto" | "accepted" | "skipped" | null;
  applied: number;
  apply_error: string | null;
};
