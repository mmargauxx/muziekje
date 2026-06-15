import { NextResponse } from "next/server";
import { disconnectSpotify } from "@/lib/spotify/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  disconnectSpotify();
  return NextResponse.json({ ok: true });
}
