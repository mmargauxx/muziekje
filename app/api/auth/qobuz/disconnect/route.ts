import { NextResponse } from "next/server";
import { disconnectQobuz } from "@/lib/qobuz/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  disconnectQobuz();
  return NextResponse.json({ ok: true });
}
