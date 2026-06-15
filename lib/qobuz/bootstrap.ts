import { createHash } from "node:crypto";
import { kvGet, kvSet } from "@/lib/db";

// The Qobuz API needs an `app_id`. Official apps get one from Qobuz; unofficially
// it's embedded in the web player's JS bundle. For the migration write-path
// (login, search, favorites, playlists) the app_id alone is sufficient — the
// signed `app_secret` is only needed for file-download URLs, which we never use.
//
// The bundle embeds MULTIPLE app_ids for different contexts (analytics, streaming,
// the web API, …). Only some are accepted by `user/login`; others return
// "User authentication is required" regardless of credentials. We can't tell them
// apart by name reliably across bundle versions, so we scrape every candidate and
// probe each against the login endpoint, keeping the one that actually validates
// credentials.
//
// Resolution order: env override -> cached -> scrape + probe from the web player.

const LOGIN_PAGE = "https://play.qobuz.com/login";
const PLAY_BASE = "https://play.qobuz.com";
const API_BASE = "https://www.qobuz.com/api.json/0.2";

type AppCreds = { appId: string; secret: string | null };

export async function getAppId(): Promise<string> {
  return (await getAppCreds()).appId;
}

export async function getAppCreds(): Promise<AppCreds> {
  const envId = process.env.QOBUZ_APP_ID;
  if (envId) {
    return { appId: envId, secret: process.env.QOBUZ_APP_SECRET ?? null };
  }
  const cached = kvGet<AppCreds>("qobuz_app");
  if (cached?.appId) return cached;

  const scraped = await scrapeAppCreds();
  kvSet("qobuz_app", scraped);
  return scraped;
}

/** Does this app_id reach the credential check on `user/login` (vs being
 *  rejected outright)? We send a throwaway login; a login-capable app_id answers
 *  with an "invalid credentials" style error rather than "authentication required"
 *  or "invalid app_id". */
async function isLoginCapable(appId: string): Promise<boolean> {
  const dummyPw = createHash("md5").update("muziekje-probe").digest("hex");
  const qs = new URLSearchParams({
    app_id: appId,
    email: "muziekje-probe@example.invalid",
    password: dummyPw,
  });
  try {
    const res = await fetch(`${API_BASE}/user/login?${qs}`, {
      headers: { "X-App-Id": appId },
    });
    const data = (await res.json().catch(() => ({}))) as {
      message?: string;
      user_auth_token?: string;
    };
    if (data.user_auth_token) return true;
    return /invalid\s+username|credential|password\s+combination/i.test(
      data.message ?? "",
    );
  } catch {
    return false;
  }
}

async function scrapeAppCreds(): Promise<AppCreds> {
  const loginHtml = await (await fetch(LOGIN_PAGE)).text();
  // The login page references a bundle like /resources/X.Y.Z-bNNNN/bundle.js
  const bundleMatch = loginHtml.match(/<script src="(\/resources\/[^"]+\/bundle\.js)"/);
  if (!bundleMatch) {
    throw new Error(
      "Kon de Qobuz web-player bundle niet vinden. Zet desnoods QOBUZ_APP_ID handmatig in .env.local.",
    );
  }
  const bundle = await (await fetch(PLAY_BASE + bundleMatch[1])).text();

  // Collect every app_id candidate the bundle mentions, in first-seen order.
  const candidates = [
    ...new Set([...bundle.matchAll(/appId:"(\d+)"/g)].map((m) => m[1])),
  ];
  if (candidates.length === 0) {
    throw new Error(
      "Kon geen app_id uit de Qobuz bundle halen. Zet QOBUZ_APP_ID handmatig in .env.local.",
    );
  }

  // Probe candidates to find the one the login endpoint accepts.
  for (const appId of candidates) {
    if (await isLoginCapable(appId)) {
      const secret = bundle.match(/appSecret:"(\w+)"/)?.[1] ?? null;
      return { appId, secret };
    }
  }

  throw new Error(
    `Geen van de gevonden Qobuz app_id's (${candidates.join(", ")}) werd door de login-endpoint geaccepteerd. Zet QOBUZ_APP_ID handmatig in .env.local.`,
  );
}
