/**
 * Dev seed — online-election-system.
 *
 * Idempotent. Seeds the minimum DATA THAT SHOULD EXIST for 5 sample logins to
 * work end-to-end against the local dev API (NODE_ENV=development):
 *   - 5 Districts (BKK-01..BKK-05) with COUNCIL seat counts
 *   - 3 Voter rows (fixed UUIDs) — VOTER logins (sub = Voter.id so /ballot resolves)
 *   - 2 UserAccount rows (EC_ADMIN, OBSERVER) — staff/observer logins
 *   - 1 ACTIVE Election + GOVERNOR candidates + COUNCIL candidates per district
 *   - 1 OPEN PollSchedule (so ballots load + poll is open) + open RegistrationWindow
 *
 * Then it MINTS a session JWT (HS256, iss=election, aud=api) for each of the 5
 * users — signed with JWT_SIGNING_KEY — and prints copy-paste login samples.
 *
 * Dev-login background (see report): the public OIDC+OTP flow (code `valid-*`,
 * OTP `123456`) always yields role VOTER with subject `sub-*` which is NOT a
 * Voter UUID, so it cannot vote. The faithful "DB-backed" logins below mint a
 * JWT whose `sub` = the seeded Voter UUID (voters) or a role claim (admin/observer).
 *
 * Run: tsx prisma/seed.ts   (DATABASE_URL + JWT_SIGNING_KEY from env/.env)
 */
import { createHmac } from "node:crypto";

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const JWT_SIGNING_KEY = process.env.JWT_SIGNING_KEY ?? "placeholder-signing-key-0123456789";
const TOKEN_TTL_SECONDS = 12 * 60 * 60; // 12h — comfortable for manual testing

const ELECTION_ID = "11111111-1111-1111-1111-111111111111";

/** Districts (code → seatCount 1–3). */
const DISTRICTS = [
  { code: "BKK-01", name: "เขตพระนคร", seatCount: 1 },
  { code: "BKK-02", name: "เขตดุสิต", seatCount: 2 },
  { code: "BKK-03", name: "เขตบางรัก", seatCount: 3 },
  { code: "BKK-04", name: "เขตปทุมวัน", seatCount: 1 },
  { code: "BKK-05", name: "เขตสาทร", seatCount: 2 },
];

/** The 5 sample login users. */
interface SampleUser {
  readonly key: string;
  readonly persona: string;
  readonly role: "VOTER" | "EC_ADMIN" | "OBSERVER";
  /** JWT subject: Voter UUID for voters; opaque subject for staff/observer. */
  readonly sub: string;
  readonly districtCode?: string;
  readonly nationalIdHash?: string;
}

const USERS: SampleUser[] = [
  {
    key: "somchai",
    persona: "สมชาย — ประชาชนผู้มีสิทธิ์ (เขตพระนคร)",
    role: "VOTER",
    sub: "a0000000-0000-4000-8000-000000000001",
    districtCode: "BKK-01",
    nationalIdHash: "seed-hash-somchai-bkk01",
  },
  {
    key: "somsri",
    persona: "ป้าสมศรี — ผู้สูงอายุ/ผู้พิการ (เขตดุสิต)",
    role: "VOTER",
    sub: "a0000000-0000-4000-8000-000000000002",
    districtCode: "BKK-02",
    nationalIdHash: "seed-hash-somsri-bkk02",
  },
  {
    key: "nattha",
    persona: "ณัฐ — นักศึกษาผู้มีสิทธิ์ (เขตบางรัก)",
    role: "VOTER",
    sub: "a0000000-0000-4000-8000-000000000003",
    districtCode: "BKK-03",
    nationalIdHash: "seed-hash-nattha-bkk03",
  },
  {
    key: "ec-admin",
    persona: "เจ้าหน้าที่ กกต. (ผู้ดูแลการเลือกตั้ง)",
    role: "EC_ADMIN",
    sub: "ec-admin-001",
  },
  {
    key: "observer",
    persona: "ผู้สังเกตการณ์ (พรรค/NGO/สื่อ)",
    role: "OBSERVER",
    sub: "observer-001",
  },
];

/** Minimal HS256 JWT signer (dependency-free) matching the foundation JwtService. */
function base64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url");
}
function mintToken(sub: string, role: string): string {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "HS256", typ: "JWT" };
  const payload = { sub, role, iss: "election", aud: "api", iat: now, exp: now + TOKEN_TTL_SECONDS };
  const head = base64url(JSON.stringify(header));
  const body = base64url(JSON.stringify(payload));
  const sig = createHmac("sha256", JWT_SIGNING_KEY).update(`${head}.${body}`).digest("base64url");
  return `${head}.${body}.${sig}`;
}

async function main(): Promise<void> {
  // 1) Districts
  for (const d of DISTRICTS) {
    await prisma.district.upsert({
      where: { code: d.code },
      create: d,
      update: { name: d.name, seatCount: d.seatCount },
    });
  }

  // 2) Voters (fixed UUIDs → usable as JWT sub)
  for (const u of USERS.filter((x) => x.role === "VOTER")) {
    await prisma.voter.upsert({
      where: { id: u.sub },
      create: { id: u.sub, nationalIdHash: u.nationalIdHash!, districtCode: u.districtCode! },
      update: { districtCode: u.districtCode! },
    });
  }

  // 3) Staff / observer accounts (DB faithfulness; auth reads role from the JWT)
  await prisma.userAccount.upsert({
    where: { subject: "ec-admin-001" },
    create: { subject: "ec-admin-001", role: "EC_ADMIN", status: "ACTIVE" },
    update: { role: "EC_ADMIN", status: "ACTIVE" },
  });
  await prisma.userAccount.upsert({
    where: { subject: "observer-001" },
    create: { subject: "observer-001", role: "OBSERVER", status: "ACTIVE" },
    update: { role: "OBSERVER", status: "ACTIVE" },
  });

  // 4) Election (ACTIVE) — recreate candidates idempotently
  await prisma.election.upsert({
    where: { id: ELECTION_ID },
    create: { id: ELECTION_ID, name: "เลือกตั้งผู้ว่าฯ กทม. และ สก. (ตัวอย่าง dev)", status: "ACTIVE" },
    update: { status: "ACTIVE" },
  });
  await prisma.candidate.deleteMany({ where: { electionId: ELECTION_ID } });

  // GOVERNOR candidates (districtCode = null, citywide)
  const governors = [
    { number: 1, name: "ผู้สมัครผู้ว่าฯ หมายเลข 1", party: "พรรค ก" },
    { number: 2, name: "ผู้สมัครผู้ว่าฯ หมายเลข 2", party: "พรรค ข" },
    { number: 3, name: "ผู้สมัครผู้ว่าฯ หมายเลข 3 (อิสระ)", party: null },
  ];
  for (const g of governors) {
    await prisma.candidate.create({
      data: { electionId: ELECTION_ID, ballotType: "GOVERNOR", districtCode: null, number: g.number, name: g.name, party: g.party },
    });
  }

  // COUNCIL candidates per district (2 per district)
  for (const d of DISTRICTS) {
    for (const number of [1, 2]) {
      await prisma.candidate.create({
        data: {
          electionId: ELECTION_ID,
          ballotType: "COUNCIL",
          districtCode: d.code,
          number,
          name: `ผู้สมัคร สก. ${d.code} หมายเลข ${number}`,
          party: number === 1 ? "พรรค ก" : "พรรค ข",
        },
      });
    }
  }

  // 5) OPEN poll schedule + open registration window (now-1h .. now+30d)
  const openAt = new Date(Date.now() - 60 * 60 * 1000);
  const closeAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  await prisma.pollSchedule.upsert({
    where: { electionId: ELECTION_ID },
    create: { electionId: ELECTION_ID, openAt, closeAt, state: "OPEN" },
    update: { openAt, closeAt, state: "OPEN" },
  });
  await prisma.registrationWindow.upsert({
    where: { electionId: ELECTION_ID },
    create: { electionId: ELECTION_ID, opensAt: openAt, closesAt: closeAt },
    update: { opensAt: openAt, closesAt: closeAt },
  });

  // 6) Print the 5 login samples with minted tokens
  const lines: string[] = [];
  lines.push("");
  lines.push("============================================================");
  lines.push(" SEED COMPLETE — electionId = " + ELECTION_ID);
  lines.push(" 5 ตัวอย่างการเข้าสู่ระบบ (mock logins) — Bearer token (HS256, 12h)");
  lines.push("============================================================");
  for (const u of USERS) {
    const token = mintToken(u.sub, u.role);
    lines.push("");
    lines.push(`# ${u.key}  [${u.role}] — ${u.persona}`);
    lines.push(`  sub        : ${u.sub}${u.districtCode ? "  (district " + u.districtCode + ")" : ""}`);
    lines.push(`  Bearer     : ${token}`);
  }
  lines.push("");
  // eslint-disable-next-line no-console
  console.log(lines.join("\n"));
}

main()
  .catch((e) => {
    // eslint-disable-next-line no-console
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => {
    void prisma.$disconnect();
  });
