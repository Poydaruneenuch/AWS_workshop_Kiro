/**
 * Thai dictionary (default locale). Keys are dot-namespaced by area. This file
 * is the canonical shape that other locales must satisfy (see `Dictionary`).
 */
export const th = {
  "app.title": "ระบบเลือกตั้งออนไลน์",
  "app.description": "ระบบเลือกตั้งออนไลน์สำหรับผู้ว่าราชการกรุงเทพมหานครและสมาชิกสภากรุงเทพมหานคร",
  "a11y.skipToContent": "ข้ามไปยังเนื้อหาหลัก",
  "nav.label": "เมนูหลัก",
  "nav.home": "หน้าแรก",
  "landing.heading": "ยินดีต้อนรับสู่ระบบเลือกตั้งออนไลน์",
  "landing.intro":
    "ลงคะแนนได้อย่างสะดวก ปลอดภัย และตรวจสอบได้ ระบบรองรับการเข้าถึงตามมาตรฐาน WCAG 2.1 ระดับ AA",
  "landing.cta.login": "เข้าสู่ระบบเพื่อลงคะแนน",
  "landing.cta.learnMore": "เรียนรู้เพิ่มเติม",
  "footer.copyright": "กรุงเทพมหานคร",
  "common.loading": "กำลังโหลด...",
  "common.error": "เกิดข้อผิดพลาด",
  "common.retry": "ลองอีกครั้ง",
  "common.backToHome": "กลับหน้าแรก",
  "about.heading": "เกี่ยวกับระบบ",
  "about.intro":
    "ระบบเลือกตั้งออนไลน์เป็นช่องทางเพิ่มเติมจากคูหาปกติ เพื่อเพิ่มความสะดวก ปลอดภัย และความโปร่งใสในการเลือกตั้งผู้ว่าราชการกรุงเทพมหานครและสมาชิกสภากรุงเทพมหานคร",
  "about.body":
    "ระบบออกแบบตามหลักความปลอดภัยขั้นสูง (end-to-end encryption, unlinkability, ตรวจสอบได้) และมาตรฐานการเข้าถึง WCAG 2.1 ระดับ AA ฟีเจอร์การลงคะแนนและยืนยันตัวตนจะทยอยเปิดให้บริการในเฟสถัดไป",
  "login.heading": "เข้าสู่ระบบ",
  "login.comingSoon":
    "การยืนยันตัวตนด้วย Digital ID (ThaiD / NDID) อยู่ระหว่างการพัฒนา ขณะนี้ยังไม่เปิดให้เข้าสู่ระบบ",
  "results.metaTitle": "ผลการเลือกตั้ง",
  "results.heading": "ผลการเลือกตั้ง",
  "results.intro":
    "ผลการเลือกตั้งสาธารณะแบบเรียลไทม์ ผู้ว่าราชการกรุงเทพมหานครและสมาชิกสภากรุงเทพมหานคร พร้อมข้อมูลตรวจสอบความถูกต้อง",
  "results.pending.heading": "ยังไม่ประกาศผล",
  "results.pending.body":
    "ขณะนี้ยังไม่มีการประกาศผลการเลือกตั้งสำหรับการเลือกตั้งนี้ ระบบจะแสดงผลโดยอัตโนมัติเมื่อมีการประกาศผลอย่างเป็นทางการ",
  "results.governor.heading": "ผลผู้ว่าราชการกรุงเทพมหานคร (ผู้ว่าฯ)",
  "results.council.heading": "ผลสมาชิกสภากรุงเทพมหานคร (สก.) รายเขต",
  "results.table.number": "หมายเลข",
  "results.table.candidate": "ผู้สมัคร",
  "results.table.votes": "คะแนน",
  "results.candidate.fallback": "ผู้สมัคร",
  "results.noVote": "ไม่ประสงค์ลงคะแนน",
  "results.turnout": "ผู้มาใช้สิทธิ์ (จำนวนบัตรทั้งหมด)",
  "results.district": "เขต {code}",
  "results.publishedAt": "ประกาศผลเมื่อ",
  "results.lastUpdatedAt": "ปรับปรุงล่าสุด",
  "results.verification.heading": "การตรวจสอบความถูกต้อง",
  "results.verification.merkleRoot": "Merkle root ของบันทึกคะแนน",
  "results.live.connected": "เชื่อมต่อแบบเรียลไทม์",
  "results.live.connecting": "กำลังเชื่อมต่อแบบเรียลไทม์...",
  "results.live.offline": "แสดงผลล่าสุด (ไม่ได้เชื่อมต่อแบบเรียลไทม์)",
  "results.live.updated": "อัปเดตผลล่าสุดแล้ว",
} as const;

export type TranslationKey = keyof typeof th;
export type Dictionary = Record<TranslationKey, string>;
