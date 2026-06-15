// Local-only Qobuz login diagnostic. Nothing is stored; the only network calls
// are to Qobuz's official API. Run with your real credentials as env vars:
//
//   QB_EMAIL='you@example.com' QB_PASS='yourpassword' node scripts/qobuz-login-test.mjs
//
// It scrapes the app_id, then tries several login variants and prints the
// status + message for each so we can see which one Qobuz accepts.

import { createHash } from "node:crypto";

const md5 = (s) => createHash("md5").update(s).digest("hex");
const API = "https://www.qobuz.com/api.json/0.2";

const email = process.env.QB_EMAIL;
const pass = process.env.QB_PASS;
if (!email || !pass) {
  console.error("Set QB_EMAIL and QB_PASS env vars.");
  process.exit(1);
}
const pwMd5 = md5(pass);

async function appId() {
  const html = await (await fetch("https://play.qobuz.com/login")).text();
  const bundle = html.match(/\/resources\/[^"]+\/bundle\.js/)?.[0];
  const js = await (await fetch("https://play.qobuz.com" + bundle)).text();
  const id =
    js.match(/production:\{api:\{appId:"(\d+)"/)?.[1] ??
    js.match(/app_id:"(\d+)"/)?.[1];
  console.log("app_id:", id, "| bundle:", bundle);
  return id;
}

async function tryLogin(label, { method, params, body, headers }) {
  const qs = new URLSearchParams(params).toString();
  const url = `${API}/user/login${qs ? "?" + qs : ""}`;
  const res = await fetch(url, { method, headers, body });
  let parsed;
  const text = await res.text();
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = text.slice(0, 120);
  }
  const ok = res.ok && parsed?.user_auth_token;
  console.log(
    `\n[${label}] ${method} -> HTTP ${res.status} ${ok ? "✅ TOKEN" : "❌"}`,
  );
  console.log("  ", typeof parsed === "string" ? parsed : JSON.stringify(parsed).slice(0, 200));
}

const id = await appId();
const H = { "X-App-Id": id };

// 1) GET with email param (current app behavior, but as GET)
await tryLogin("GET email", {
  method: "GET",
  params: { app_id: id, email, password: pwMd5 },
  headers: H,
});

// 2) GET with username param
await tryLogin("GET username", {
  method: "GET",
  params: { app_id: id, username: email, password: pwMd5 },
  headers: H,
});

// 3) POST with query params (what the app does now)
await tryLogin("POST query email", {
  method: "POST",
  params: { app_id: id, email, password: pwMd5 },
  headers: H,
});

// 4) POST form body
await tryLogin("POST form email", {
  method: "POST",
  params: { app_id: id },
  headers: { ...H, "Content-Type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({ email, password: pwMd5 }).toString(),
});

// 5) GET with plaintext password (in case md5 is the problem)
await tryLogin("GET email plaintext pw", {
  method: "GET",
  params: { app_id: id, email, password: pass },
  headers: H,
});
