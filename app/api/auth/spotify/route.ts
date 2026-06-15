import { NextResponse } from "next/server";
import { buildAuthUrl } from "@/lib/spotify/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.redirect(buildAuthUrl());
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
