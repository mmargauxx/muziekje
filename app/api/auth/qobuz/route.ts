import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { login } from "@/lib/qobuz/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({ email: z.string().email(), password: z.string().min(1) });

export async function POST(req: NextRequest) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "E-mail en wachtwoord zijn vereist." }, { status: 400 });
  }
  try {
    const auth = await login(parsed.data.email, parsed.data.password);
    return NextResponse.json({ ok: true, user: auth.displayName });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
