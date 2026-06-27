/**
 * DevAuthController (core/interface/http/auth) — DEV-ONLY login.
 *
 * ⚠️ NOT FOR PRODUCTION. Registered ONLY when `NODE_ENV !== "production"` (the
 * composition root passes `enableDevLogin`), and every handler additionally
 * fails closed with 404 if the process is somehow production. It issues a real
 * foundation session JWT (same {@link JwtService} the app verifies) for a small
 * set of SEEDED sample accounts, so the web login button works end-to-end in
 * local dev without the external Digital ID (ThaiD/NDID) provider.
 *
 * The real login path is OIDC (Authorization Code + PKCE) + OTP via identity-auth;
 * this shortcut exists purely so the seeded demo users (3 voters whose `sub`
 * equals their `Voter.id`, plus an EC_ADMIN and an OBSERVER) can be exercised
 * from the UI. The accounts here MUST stay in sync with `prisma/seed.ts`.
 */
import { Body, Controller, Get, Inject, NotFoundException, Post } from "@nestjs/common";

import { Role, ValidationError } from "../../../domain";
import { JWT_SERVICE } from "../../../infrastructure/auth/auth.tokens";
import type { JwtService } from "../../../infrastructure/auth/jwt.service";

/** Dev session lifetime — 12h, comfortable for manual testing. */
const DEV_TOKEN_TTL_SECONDS = 12 * 60 * 60;

/** A seeded dev account (kept in sync with prisma/seed.ts). */
interface DevAccount {
  readonly key: string;
  readonly persona: string;
  readonly role: Role;
  /** JWT subject — a Voter.id UUID for voters; an opaque subject for staff. */
  readonly sub: string;
  readonly districtCode?: string;
}

/** The 5 sample logins (mirror prisma/seed.ts). */
const DEV_ACCOUNTS: readonly DevAccount[] = [
  { key: "somchai", persona: "สมชาย — ประชาชนผู้มีสิทธิ์ (เขตพระนคร)", role: Role.VOTER, sub: "a0000000-0000-4000-8000-000000000001", districtCode: "BKK-01" },
  { key: "somsri", persona: "ป้าสมศรี — ผู้สูงอายุ/ผู้พิการ (เขตดุสิต)", role: Role.VOTER, sub: "a0000000-0000-4000-8000-000000000002", districtCode: "BKK-02" },
  { key: "nattha", persona: "ณัฐ — นักศึกษาผู้มีสิทธิ์ (เขตบางรัก)", role: Role.VOTER, sub: "a0000000-0000-4000-8000-000000000003", districtCode: "BKK-03" },
  { key: "ec-admin", persona: "เจ้าหน้าที่ กกต. (ผู้ดูแลการเลือกตั้ง)", role: Role.EC_ADMIN, sub: "ec-admin-001" },
  { key: "observer", persona: "ผู้สังเกตการณ์ (พรรค/NGO/สื่อ)", role: Role.OBSERVER, sub: "observer-001" },
];

/** Public projection of a dev account (no token). */
interface DevAccountView {
  readonly key: string;
  readonly persona: string;
  readonly role: Role;
  readonly subject: string;
  readonly districtCode: string | null;
}

/** Login response — a ready-to-use Bearer session. */
interface DevLoginResponse extends DevAccountView {
  readonly accessToken: string;
  readonly expiresIn: number;
}

@Controller("auth/dev")
export class DevAuthController {
  constructor(@Inject(JWT_SERVICE) private readonly jwt: JwtService) {}

  /** Fail closed: this controller must never serve in production. */
  private assertDev(): void {
    if (process.env.NODE_ENV === "production") {
      throw new NotFoundException();
    }
  }

  /** Lists the seeded dev accounts (for the web login picker). */
  @Get("accounts")
  listAccounts(): { accounts: DevAccountView[] } {
    this.assertDev();
    return { accounts: DEV_ACCOUNTS.map(toView) };
  }

  /** Issues a real session JWT for a seeded account by `accountKey`. */
  @Post("login")
  async login(@Body() body: unknown): Promise<DevLoginResponse> {
    this.assertDev();
    const accountKey = (body as { accountKey?: unknown } | null)?.accountKey;
    if (typeof accountKey !== "string" || accountKey.length === 0) {
      throw new ValidationError("ต้องระบุ accountKey", { details: { field: "accountKey" } });
    }
    const account = DEV_ACCOUNTS.find((a) => a.key === accountKey);
    if (account === undefined) {
      throw new ValidationError("ไม่พบบัญชีตัวอย่างสำหรับ accountKey นี้", { details: { accountKey } });
    }

    const accessToken = await this.jwt.issue(
      { sub: account.sub, role: account.role },
      { expiresInSeconds: DEV_TOKEN_TTL_SECONDS },
    );

    return { ...toView(account), accessToken, expiresIn: DEV_TOKEN_TTL_SECONDS };
  }
}

/** Projects a dev account to its public (token-free) view. */
function toView(a: DevAccount): DevAccountView {
  return {
    key: a.key,
    persona: a.persona,
    role: a.role,
    subject: a.sub,
    districtCode: a.districtCode ?? null,
  };
}
