/**
 * Smoke-test the 5 seeded logins + the dev OIDC+OTP flow against the live API.
 * Run: tsx scripts/smoke-logins.ts   (BASE_URL/ JWT_SIGNING_KEY from env/.env)
 */
import { createHmac } from "node:crypto";

const BASE = process.env.BASE_URL ?? "http://localhost:3001/api/v1";
const KEY = process.env.JWT_SIGNING_KEY ?? "placeholder-signing-key-0123456789";
const ELECTION_ID = "11111111-1111-1111-1111-111111111111";

function b64url(i: string): string {
  return Buffer.from(i).toString("base64url");
}
function mint(sub: string, role: string): string {
  const now = Math.floor(Date.now() / 1000);
  const h = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const p = b64url(JSON.stringify({ sub, role, iss: "election", aud: "api", iat: now, exp: now + 43200 }));
  const s = createHmac("sha256", KEY).update(`${h}.${p}`).digest("base64url");
  return `${h}.${p}.${s}`;
}
async function call(method: string, path: string, opts: { token?: string; body?: unknown } = {}): Promise<{ status: number; json: unknown }> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    ...(opts.body === undefined ? {} : { body: JSON.stringify(opts.body) }),
  });
  let json: unknown = null;
  try { json = await res.json(); } catch { /* no body */ }
  return { status: res.status, json };
}
function line(label: string, status: number, extra = ""): void {
  // eslint-disable-next-line no-console
  console.log(`  ${status.toString().padEnd(3)}  ${label}${extra ? "  → " + extra : ""}`);
}

async function main(): Promise<void> {
  const somchai = mint("a0000000-0000-4000-8000-000000000001", "VOTER");
  const ecAdmin = mint("ec-admin-001", "EC_ADMIN");
  const observer = mint("observer-001", "OBSERVER");

  // eslint-disable-next-line no-console
  console.log(`\n=== A) /auth/me (identity + role from token) — ${BASE} ===`);
  for (const [name, tok] of [["somchai(VOTER)", somchai], ["ec-admin(EC_ADMIN)", ecAdmin], ["observer(OBSERVER)", observer]] as const) {
    const r = await call("GET", "/auth/me", { token: tok });
    line(`GET /auth/me as ${name}`, r.status, JSON.stringify((r.json as { data?: unknown })?.data ?? r.json));
  }
  const noAuth = await call("GET", "/auth/me");
  line("GET /auth/me (no token) [expect 401]", noAuth.status);

  // eslint-disable-next-line no-console
  console.log("\n=== B) RBAC on admin endpoints ===");
  const obsAdmin = await call("POST", "/admin/elections", { token: observer, body: { name: "x" } });
  line("POST /admin/elections as OBSERVER [expect 403]", obsAdmin.status, (obsAdmin.json as { error?: { code?: string } })?.error?.code ?? "");
  const anonAdmin = await call("POST", "/admin/elections", { body: { name: "x" } });
  line("POST /admin/elections (no token) [expect 401]", anonAdmin.status);

  // eslint-disable-next-line no-console
  console.log("\n=== C) VOTER loads their ballot (poll OPEN, seeded candidates) ===");
  const ballot = await call("GET", `/ballot?electionId=${ELECTION_ID}`, { token: somchai });
  const bd = (ballot.json as { data?: { districtCode?: string; governor?: { candidates?: unknown[] }; council?: { candidates?: unknown[]; seatCount?: number } } })?.data;
  line(`GET /ballot?electionId as somchai [expect 200]`, ballot.status,
    bd ? `district=${bd.districtCode} gov=${bd.governor?.candidates?.length ?? "?"} councilSeats=${bd.council?.seatCount ?? "?"} councilCands=${bd.council?.candidates?.length ?? "?"}` : JSON.stringify(ballot.json));

  // eslint-disable-next-line no-console
  console.log("\n=== D) Dev OIDC + OTP login flow (mock Digital ID) → VOTER session ===");
  const start = await call("POST", "/auth/identity/start", { body: {} });
  const state = (start.json as { data?: { state?: string } })?.data?.state;
  line("POST /auth/identity/start", start.status, `state=${state ? "ok" : "?"}`);
  const cb = await call("POST", "/auth/identity/callback", { body: { code: "valid-demo", state } });
  const cbd = (cb.json as { data?: { sessionId?: string; subject?: string; status?: string } })?.data;
  line("POST /auth/identity/callback {code:valid-demo}", cb.status, `subject=${cbd?.subject} status=${cbd?.status}`);
  const send = await call("POST", "/auth/otp/send", { body: { sessionId: cbd?.sessionId, subject: cbd?.subject } });
  const otpRef = (send.json as { data?: { otpRef?: string } })?.data?.otpRef;
  line("POST /auth/otp/send", send.status, `otpRef=${otpRef}`);
  const verify = await call("POST", "/auth/otp/verify", { body: { sessionId: cbd?.sessionId, otpRef, code: "123456" } });
  const vd = (verify.json as { data?: { role?: string; subject?: string; accessToken?: string } })?.data;
  line("POST /auth/otp/verify {code:123456}", verify.status, `role=${vd?.role} subject=${vd?.subject} token=${vd?.accessToken ? "issued" : "none"}`);

  // eslint-disable-next-line no-console
  console.log("\n=== E) Public dashboard (no auth) — not published yet → 404 fail-closed ===");
  const dash = await call("GET", `/dashboard/${ELECTION_ID}/results`);
  line("GET /dashboard/{id}/results (public)", dash.status, (dash.json as { error?: { code?: string } })?.error?.code ?? "ok");
  // eslint-disable-next-line no-console
  console.log("");
}
void main();
