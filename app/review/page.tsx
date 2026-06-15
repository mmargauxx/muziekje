"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

type Candidate = { id: string; title: string; artist: string; score?: number };
type ReviewItem = {
  id: number;
  kind: "track" | "album" | "artist";
  source: string;
  title: string;
  artist: string;
  album: string | null;
  duration_ms: number | null;
  isrc: string | null;
  playlist_name: string | null;
  status: "medium" | "low" | "unmatched";
  score: number | null;
  qobuz_id: string | null;
  qobuz_title: string | null;
  qobuz_artist: string | null;
  candidates: Candidate[];
};

const fmt = (ms: number | null) =>
  ms ? `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}` : "";

export default function Review() {
  const [items, setItems] = useState<ReviewItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const r = await fetch("/api/review?limit=200");
    const data = await r.json();
    setItems(data.items);
    setTotal(data.total);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const act = async (item_id: number, body: Record<string, unknown>) => {
    await fetch("/api/review", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ item_id, ...body }),
    });
    setItems((l) => l.filter((i) => i.id !== item_id));
    setTotal((t) => t - 1);
  };

  return (
    <main className="mx-auto w-full max-w-3xl px-5 py-10">
      <div className="mb-6 flex items-center justify-between">
        <div>
          <Link href="/" className="text-xs text-neutral-500 underline">
            ← terug
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">Review</h1>
          <p className="text-sm text-neutral-500">
            {total} item(s) om na te kijken. Zekere matches zijn al goedgekeurd.
          </p>
        </div>
      </div>

      {loading ? (
        <p className="text-sm text-neutral-500">Laden…</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-emerald-600">Niets meer te beoordelen 🎉</p>
      ) : (
        <ul className="space-y-3">
          {items.map((it) => (
            <ReviewCard key={it.id} item={it} onAct={act} />
          ))}
        </ul>
      )}
    </main>
  );
}

function ReviewCard({
  item,
  onAct,
}: {
  item: ReviewItem;
  onAct: (id: number, body: Record<string, unknown>) => void;
}) {
  const [results, setResults] = useState<Candidate[]>([]);
  const [q, setQ] = useState(`${item.artist} ${item.title}`);
  const [searching, setSearching] = useState(false);

  const search = async () => {
    setSearching(true);
    const r = await fetch(
      `/api/qobuz/search?kind=${item.kind}&q=${encodeURIComponent(q)}`,
    );
    const data = await r.json();
    setResults(data.items ?? []);
    setSearching(false);
  };

  const choose = (c: Candidate) =>
    onAct(item.id, {
      action: "choose",
      qobuz_id: c.id,
      qobuz_title: c.title,
      qobuz_artist: c.artist,
    });

  const badge =
    item.status === "unmatched"
      ? "bg-red-100 text-red-700"
      : item.status === "low"
        ? "bg-amber-100 text-amber-700"
        : "bg-yellow-100 text-yellow-700";

  return (
    <li className="rounded-xl border border-neutral-200 p-4 dark:border-neutral-800">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${badge}`}>
              {item.status}
            </span>
            <span className="text-[10px] text-neutral-400">{item.kind}</span>
          </div>
          <p className="mt-1 font-medium">{item.title}</p>
          <p className="text-sm text-neutral-500">
            {item.artist}
            {item.album && ` · ${item.album}`}
            {item.duration_ms ? ` · ${fmt(item.duration_ms)}` : ""}
          </p>
          <p className="text-[11px] text-neutral-400">
            {item.source === "playlist" ? `playlist: ${item.playlist_name}` : item.source}
            {item.isrc && ` · ISRC ${item.isrc}`}
          </p>
        </div>
        <button
          onClick={() => onAct(item.id, { action: "skip" })}
          className="shrink-0 rounded-md border border-neutral-300 px-3 py-1.5 text-xs text-neutral-600 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-300"
        >
          Overslaan
        </button>
      </div>

      {/* best guess */}
      {item.qobuz_id && (
        <div className="mt-3 flex items-center justify-between rounded-lg bg-neutral-50 px-3 py-2 dark:bg-neutral-900">
          <span className="text-sm">
            Beste gok: <b>{item.qobuz_title}</b> — {item.qobuz_artist}
            {item.score != null && (
              <span className="text-neutral-400"> ({Math.round(item.score * 100)}%)</span>
            )}
          </span>
          <button
            onClick={() => onAct(item.id, { action: "accept" })}
            className="rounded-md bg-violet-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-violet-500"
          >
            Accepteer
          </button>
        </div>
      )}

      {/* candidates */}
      {item.candidates.length > 1 && (
        <div className="mt-2 space-y-1">
          {item.candidates.slice(1).map((c) => (
            <CandidateRow key={c.id} c={c} onChoose={() => choose(c)} />
          ))}
        </div>
      )}

      {/* manual search */}
      <div className="mt-3 flex gap-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && search()}
          className="flex-1 rounded-md border border-neutral-300 bg-transparent px-3 py-1.5 text-sm outline-none focus:border-violet-500 dark:border-neutral-700"
          placeholder="Zoek handmatig op Qobuz…"
        />
        <button
          onClick={search}
          disabled={searching}
          className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-50 dark:border-neutral-700"
        >
          {searching ? "…" : "Zoek"}
        </button>
      </div>
      {results.length > 0 && (
        <div className="mt-2 space-y-1">
          {results.map((c) => (
            <CandidateRow key={c.id} c={c} onChoose={() => choose(c)} />
          ))}
        </div>
      )}
    </li>
  );
}

function CandidateRow({ c, onChoose }: { c: Candidate; onChoose: () => void }) {
  return (
    <div className="flex items-center justify-between rounded-md px-3 py-1.5 text-sm hover:bg-neutral-50 dark:hover:bg-neutral-900">
      <span>
        {c.title} — <span className="text-neutral-500">{c.artist}</span>
        {c.score != null && (
          <span className="text-neutral-400"> ({Math.round(c.score * 100)}%)</span>
        )}
      </span>
      <button
        onClick={onChoose}
        className="rounded-md border border-violet-600 px-2.5 py-1 text-xs text-violet-600 hover:bg-violet-50 dark:hover:bg-violet-950"
      >
        Kies
      </button>
    </div>
  );
}
