"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { runStream, type Progress } from "@/lib/clientStream";

type Status = {
  spotify: { connected: boolean };
  qobuz: { connected: boolean; user: string | null };
  library: { total: number; kinds: Record<string, number>; playlists: number };
  matches: { total: number; high: number; medium: number; low: number; unmatched: number };
  needsReview: number;
  applied: number;
  failed: number;
};

export default function Home() {
  const [status, setStatus] = useState<Status | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [qEmail, setQEmail] = useState("");
  const [qPass, setQPass] = useState("");
  const [qErr, setQErr] = useState<string | null>(null);
  const logRef = useRef<HTMLDivElement>(null);

  const refresh = useCallback(async () => {
    const r = await fetch("/api/status");
    setStatus(await r.json());
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [log]);

  const addLog = (m: string) => setLog((l) => [...l, m]);

  const run = async (name: string, url: string) => {
    setBusy(name);
    setLog([]);
    setProgress(null);
    await runStream(url, {
      onLog: addLog,
      onProgress: (p) => {
        // Keep the phase label even when an update only carries an item title.
        setProgress((prev) => ({ ...p, label: p.label ?? prev?.label }));
      },
      onError: (e) => addLog(`⚠️ Fout: ${e}`),
      onDone: (res) => addLog(`✅ Klaar — ${JSON.stringify(res)}`),
    });
    setProgress(null);
    setBusy(null);
    refresh();
  };

  const connectQobuz = async (e: React.FormEvent) => {
    e.preventDefault();
    setQErr(null);
    setBusy("qobuz");
    const r = await fetch("/api/auth/qobuz", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: qEmail, password: qPass }),
    });
    const data = await r.json();
    setBusy(null);
    if (!r.ok) setQErr(data.error ?? "Login mislukt");
    else {
      setQPass("");
      refresh();
    }
  };

  const disconnect = async (which: "spotify" | "qobuz") => {
    await fetch(`/api/auth/${which}/disconnect`, { method: "POST" });
    refresh();
  };

  const sp = status?.spotify.connected;
  const qb = status?.qobuz.connected;
  const lib = status?.library;
  const m = status?.matches;

  return (
    <main className="relative flex h-[100dvh] flex-col overflow-hidden px-8 py-6">
      <header className="mb-5 flex items-end justify-between border-b rule pb-4">
        <div>
          <p className="mb-1 font-mono text-[0.65rem] lowercase tracking-[0.25em] text-neutral-500">
            spotify → qobuz
          </p>
          <h1 className="editorial-title text-7xl">Muziekje</h1>
        </div>
        <p className="editorial-sub hidden max-w-xs text-right text-lg sm:block">
          Zet je Spotify-bibliotheek over naar Qobuz — lokaal en eenmalig.
        </p>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-2 gap-8">
        {/* Left column — the six steps */}
        <section className="flex min-h-0 flex-col gap-2.5 overflow-y-auto pr-1">
          {/* Step 1: Spotify */}
          <Card n={1} title="Spotify verbinden" done={!!sp}>
            {sp ? (
              <Row>
                <span className="text-emerald-600">Verbonden</span>
                <button className="text-xs text-neutral-500 underline" onClick={() => disconnect("spotify")}>
                  loskoppelen
                </button>
              </Row>
            ) : (
              <a href="/api/auth/spotify" className={btn}>
                Verbind Spotify
              </a>
            )}
          </Card>

          {/* Step 2: Qobuz */}
          <Card n={2} title="Qobuz verbinden" done={!!qb}>
            {qb ? (
              <Row>
                <span className="text-emerald-600">Ingelogd als {status?.qobuz.user}</span>
                <button className="text-xs text-neutral-500 underline" onClick={() => disconnect("qobuz")}>
                  loskoppelen
                </button>
              </Row>
            ) : (
              <form onSubmit={connectQobuz} className="flex flex-col gap-2">
                <input
                  type="email"
                  required
                  placeholder="Qobuz e-mail"
                  value={qEmail}
                  onChange={(e) => setQEmail(e.target.value)}
                  className={input}
                />
                <input
                  type="password"
                  required
                  placeholder="Qobuz wachtwoord"
                  value={qPass}
                  onChange={(e) => setQPass(e.target.value)}
                  className={input}
                />
                <button type="submit" disabled={busy === "qobuz"} className={btn}>
                  {busy === "qobuz" ? "Inloggen…" : "Log in op Qobuz"}
                </button>
                {qErr && <p className="text-xs text-red-500">{qErr}</p>}
              </form>
            )}
          </Card>

          {/* Step 3: Extract */}
          <Card n={3} title="Bibliotheek ophalen" done={!!lib && lib.total > 0}>
            <Row>
              <button
                disabled={!sp || !!busy}
                onClick={() => run("extract", "/api/extract")}
                className={btn}
              >
                {busy === "extract" ? "Ophalen…" : "Ophalen"}
              </button>
            </Row>
          </Card>

          {/* Step 4: Match */}
          <Card n={4} title="Matchen tegen Qobuz" done={!!m && m.total > 0}>
            <Row>
              <button
                disabled={!qb || !lib?.total || !!busy}
                onClick={() => run("match", "/api/match")}
                className={btn}
              >
                {busy === "match" ? "Matchen…" : "Matchen"}
              </button>
            </Row>
          </Card>

          {/* Step 5: Review */}
          <Card
            n={5}
            title="Onzekere matches nakijken"
            done={!!status && status.needsReview === 0 && (m?.total ?? 0) > 0}
          >
            <Row>
              <Link href="/review" className={btnOutline}>
                Review openen
              </Link>
              {status && (
                <span className="text-sm text-neutral-500">
                  {status.needsReview} te beoordelen
                </span>
              )}
            </Row>
          </Card>

          {/* Step 6: Apply */}
          <Card n={6} title="Overzetten naar Qobuz" done={!!status && status.applied > 0}>
            <Row>
              <button
                disabled={!qb || !m?.total || !!busy}
                onClick={() => run("apply", "/api/apply")}
                className={btn}
              >
                {busy === "apply" ? "Overzetten…" : "Start migratie"}
              </button>
              {status && status.applied > 0 && (
                <span className="text-sm text-neutral-500">
                  {status.applied} overgezet{status.failed > 0 && `, ${status.failed} mislukt`}
                </span>
              )}
            </Row>
          </Card>
        </section>

        {/* Right column — status, progress, log (everything stays on screen) */}
        <section className="flex min-h-0 flex-col gap-4">
          <StatsPanel lib={lib} m={m} />

          {progress && <ProgressBar p={progress} />}

          <div
            ref={logRef}
            className="min-h-0 flex-1 overflow-y-auto rounded-lg border rule bg-black/[0.02] p-3 font-mono text-xs leading-relaxed text-neutral-600 dark:bg-white/[0.02] dark:text-neutral-300"
          >
            {log.length === 0 ? (
              <p className="text-neutral-400">Logboek verschijnt hier tijdens een bewerking…</p>
            ) : (
              log.map((l, i) => <div key={i}>{l}</div>)
            )}
          </div>
        </section>
      </div>
    </main>
  );
}

const btn =
  "inline-flex items-center justify-center rounded-md bg-violet-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-40";
const btnOutline =
  "inline-flex items-center justify-center rounded-md border border-violet-600 px-4 py-2 text-sm font-medium text-violet-600 transition hover:bg-violet-50 dark:hover:bg-violet-950";
const input =
  "rounded-md border border-neutral-300 bg-transparent px-3 py-2 text-sm outline-none focus:border-violet-500 dark:border-neutral-700";

function Card({
  n,
  title,
  done,
  children,
}: {
  n: number;
  title: string;
  done?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border rule p-3">
      <div className="mb-2 flex items-center gap-2">
        <span
          className={`flex h-5 w-5 items-center justify-center rounded-full text-[0.65rem] font-semibold ${
            done
              ? "bg-emerald-500 text-white"
              : "bg-neutral-200 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300"
          }`}
        >
          {done ? "✓" : n}
        </span>
        <h2 className="font-display text-2xl leading-none">{title}</h2>
      </div>
      {children}
    </section>
  );
}

function Stat({ n, label }: { n: number; label: string }) {
  return (
    <div>
      <div className="editorial-title text-5xl tabular-nums">{n}</div>
      <div className="font-mono text-[0.6rem] lowercase tracking-[0.18em] text-neutral-500">
        {label}
      </div>
    </div>
  );
}

function StatsPanel({
  lib,
  m,
}: {
  lib: Status["library"] | undefined;
  m: Status["matches"] | undefined;
}) {
  return (
    <div className="rounded-xl border rule p-4">
      <div className="grid grid-cols-4 gap-3">
        <Stat n={lib?.kinds.track ?? 0} label="tracks" />
        <Stat n={lib?.kinds.album ?? 0} label="albums" />
        <Stat n={lib?.kinds.artist ?? 0} label="artiesten" />
        <Stat n={lib?.playlists ?? 0} label="playlists" />
      </div>
      {m && m.total > 0 && (
        <p className="mt-4 border-t rule pt-3 text-sm text-neutral-500">
          <b className="text-emerald-600">{m.high}</b> zeker · {m.medium} twijfel ·{" "}
          {m.low} zwak · {m.unmatched} niet gevonden
        </p>
      )}
    </div>
  );
}

const Row = ({ children }: { children: React.ReactNode }) => (
  <div className="flex flex-wrap items-center gap-3">{children}</div>
);

function ProgressBar({ p }: { p: Progress }) {
  const pct = p.total > 0 ? Math.round((p.done / p.total) * 100) : 0;
  return (
    <div>
      <div className="mb-1 flex items-end justify-between text-neutral-500">
        <span className="editorial-sub text-base">{p.label ?? "Bezig…"}</span>
        <span className="font-mono text-xs tabular-nums">
          {p.done} / {p.total} ({pct}%)
        </span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800">
        <div
          className="h-full rounded-full bg-violet-600 transition-[width] duration-200 ease-out"
          style={{ width: `${pct}%` }}
        />
      </div>
      {p.item && (
        <p className="font-display mt-3 truncate text-3xl leading-tight">{p.item}</p>
      )}
    </div>
  );
}
