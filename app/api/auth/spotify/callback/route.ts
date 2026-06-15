import { NextRequest, NextResponse } from "next/server";
import { exchangeCode } from "@/lib/spotify/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { searchParams, origin } = new URL(req.url);
  const error = searchParams.get("error");
  const code = searchParams.get("code");
  const state = searchParams.get("state");

  if (error) return NextResponse.redirect(`${origin}/?spotify_error=${encodeURIComponent(error)}`);
  if (!code || !state) return NextResponse.redirect(`${origin}/?spotify_error=missing_code`);

  try {
    await exchangeCode(code, state);
    return NextResponse.redirect(`${origin}/?spotify=connected`);
  } catch (e) {
    return NextResponse.redirect(
      `${origin}/?spotify_error=${encodeURIComponent((e as Error).message)}`,
    );
  }
}
