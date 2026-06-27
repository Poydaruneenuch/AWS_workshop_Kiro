"use client";

import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui";
import { apiClient, ApiError } from "@/lib/api";

/** Election seeded by prisma/seed.ts (for the post-login results link). */
const DEMO_ELECTION_ID = "11111111-1111-1111-1111-111111111111";
/** localStorage key the dev session token is stored under. */
const SESSION_KEY = "oes.session";

/** A seeded dev account as returned by GET /auth/dev/accounts. */
interface DevAccount {
  readonly key: string;
  readonly persona: string;
  readonly role: string;
  readonly subject: string;
  readonly districtCode: string | null;
}

/** The login response (account + issued Bearer session). */
interface DevSession extends DevAccount {
  readonly accessToken: string;
  readonly expiresIn: number;
}

/** Reads the persisted dev session (browser only). */
function readSession(): DevSession | null {
  if (typeof window === "undefined") return null;
  const raw = window.localStorage.getItem(SESSION_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as DevSession;
  } catch {
    return null;
  }
}

/**
 * Dev login panel — lists the seeded sample accounts and logs in by exchanging
 * the chosen account for a real session JWT via `POST /auth/dev/login`. The
 * token is stored in localStorage so subsequent authenticated calls (e.g.
 * `/auth/me`) carry it. DEV ONLY — the backend endpoint is gated to
 * `NODE_ENV !== production`.
 *
 * Accessibility: status messages use `role="status"`; state is conveyed with
 * text (not colour alone); all controls are native buttons (keyboard operable).
 */
export function DevLoginPanel() {
  const [accounts, setAccounts] = useState<DevAccount[]>([]);
  const [phase, setPhase] = useState<"loading" | "ready" | "unavailable">("loading");
  const [session, setSession] = useState<DevSession | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [verifyMsg, setVerifyMsg] = useState<string | null>(null);

  useEffect(() => {
    setSession(readSession());
    apiClient
      .get<{ accounts: DevAccount[] }>("/auth/dev/accounts")
      .then((data) => {
        setAccounts(data.accounts);
        setPhase("ready");
      })
      .catch(() => setPhase("unavailable"));
  }, []);

  const loginAs = useCallback(async (accountKey: string) => {
    setBusyKey(accountKey);
    setError(null);
    setVerifyMsg(null);
    try {
      const data = await apiClient.post<DevSession>("/auth/dev/login", { accountKey });
      window.localStorage.setItem(SESSION_KEY, JSON.stringify(data));
      setSession(data);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "เข้าสู่ระบบไม่สำเร็จ");
    } finally {
      setBusyKey(null);
    }
  }, []);

  const verify = useCallback(async () => {
    const current = readSession();
    if (!current) return;
    setVerifyMsg(null);
    try {
      const me = await apiClient.get<{ subject: string; role: string }>("/auth/me", {
        token: current.accessToken,
      });
      setVerifyMsg(`เซสชันใช้งานได้ — subject=${me.subject} role=${me.role}`);
    } catch (e) {
      setVerifyMsg(e instanceof ApiError ? `ตรวจสอบล้มเหลว: ${e.message}` : "ตรวจสอบล้มเหลว");
    }
  }, []);

  const logout = useCallback(() => {
    window.localStorage.removeItem(SESSION_KEY);
    setSession(null);
    setVerifyMsg(null);
  }, []);

  if (phase === "unavailable") {
    return (
      <p role="status" className="max-w-2xl rounded border border-border bg-surface p-4 text-muted-foreground">
        โหมดเข้าสู่ระบบสำหรับนักพัฒนาไม่พร้อมใช้งาน (ต้องรัน API ในโหมด development).
        การยืนยันตัวตนจริงผ่าน Digital ID (ThaiD/NDID) จะมาในขั้นถัดไป.
      </p>
    );
  }

  if (session) {
    return (
      <section aria-labelledby="session-heading" className="max-w-2xl space-y-3 rounded border border-border bg-surface p-4">
        <h2 id="session-heading" className="text-lg font-semibold">เข้าสู่ระบบแล้ว</h2>
        <dl className="grid grid-cols-[auto,1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="font-medium">ผู้ใช้</dt><dd>{session.persona}</dd>
          <dt className="font-medium">บทบาท</dt><dd>{session.role}</dd>
          <dt className="font-medium">subject</dt><dd className="break-all font-mono">{session.subject}</dd>
          {session.districtCode ? (<><dt className="font-medium">เขต</dt><dd>{session.districtCode}</dd></>) : null}
        </dl>
        <div role="status" aria-live="polite" className="min-h-[1.25rem] text-sm text-muted-foreground">{verifyMsg}</div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={verify}>ตรวจสอบเซสชัน (/auth/me)</Button>
          <Button asChild variant="secondary" size="sm">
            <a href={`/elections/${DEMO_ELECTION_ID}/results`}>ดูหน้าแสดงผลคะแนน</a>
          </Button>
          <Button variant="secondary" size="sm" onClick={logout}>ออกจากระบบ</Button>
        </div>
      </section>
    );
  }

  return (
    <section aria-labelledby="accounts-heading" className="max-w-2xl space-y-3">
      <p id="accounts-heading" className="text-muted-foreground">
        เลือกบัญชีตัวอย่าง (dev) เพื่อเข้าสู่ระบบ — ระบบจะออก session token จริงให้ใช้งาน
      </p>
      {error ? (
        <p role="alert" className="rounded border border-danger/40 bg-surface p-3 text-sm text-danger">{error}</p>
      ) : null}
      <ul className="space-y-2">
        {accounts.map((a) => (
          <li key={a.key} className="flex items-center justify-between gap-3 rounded border border-border bg-surface p-3">
            <span className="text-sm">
              <span className="font-medium">{a.persona}</span>
              <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-xs">{a.role}</span>
            </span>
            <Button size="sm" onClick={() => void loginAs(a.key)} disabled={busyKey !== null}>
              {busyKey === a.key ? "กำลังเข้าสู่ระบบ…" : "เข้าสู่ระบบ"}
            </Button>
          </li>
        ))}
      </ul>
      {phase === "loading" ? <p className="text-sm text-muted-foreground">กำลังโหลดบัญชี…</p> : null}
    </section>
  );
}
