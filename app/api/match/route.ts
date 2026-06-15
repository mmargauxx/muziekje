import { streamProgress } from "@/lib/stream";
import { matchAll } from "@/lib/matching/match";
import { isQobuzConnected } from "@/lib/qobuz/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST() {
  if (!isQobuzConnected()) {
    return Response.json({ error: "Qobuz is niet verbonden." }, { status: 400 });
  }
  return streamProgress((log, progress) => matchAll(log, progress));
}
