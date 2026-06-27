# Personas

## Summary
- **User Types**: 5 personas
- **Key Roles**: ผู้ลงคะแนนทั่วไป, ผู้สูงอายุ/ผู้พิการ, เจ้าหน้าที่ กกต., ผู้สังเกตการณ์, สื่อมวลชน
- **Design Implications**: ต้องมี RBAC (แยกสิทธิ์ผู้ลงคะแนน/เจ้าหน้าที่/ผู้สังเกตการณ์), Accessibility WCAG 2.1 AA, ballot secrecy, public read-only access สำหรับผลและ bulletin board

## Overview
ระบบนี้ให้บริการผู้ใช้ 5 กลุ่มที่มีบทบาทและความต้องการต่างกันชัดเจน ตั้งแต่ผู้ลงคะแนนที่ต้องการความสะดวกและความเป็นส่วนตัว ไปจนถึงผู้สังเกตการณ์ที่ต้องการความโปร่งใสตรวจสอบได้

---

## สมชาย — ประชาชนผู้มีสิทธิเลือกตั้ง (ทั่วไป)

**Role**: ผู้ลงคะแนน (วัยทำงาน, คุ้นเคยเทคโนโลยี)

**Goals**:
- ลงคะแนนได้สะดวกจากที่ไหนก็ได้โดยไม่ต้องเดินทางไปคูหา
- มั่นใจว่าคะแนนของตนปลอดภัยและถูกนับจริง

**Pain Points**:
- ไม่สะดวกลางานไปต่อคิวที่คูหา
- กังวลเรื่องความปลอดภัยและความลับของบัตร

**User Journey**: ลงทะเบียนใช้สิทธิ์ online ล่วงหน้า → วันเลือกตั้ง login + ยืนยันตัวตน → เลือกผู้ว่าฯ + สก. → review & confirm → รับ receipt → ภายหลัง verify ว่า vote ถูกนับ

**Implications**: UI ลื่นไหล ขั้นตอน ≤ 5 นาที, receipt + individual verifiability, รองรับ mobile/web

---

## ป้าสมศรี — ผู้สูงอายุ/ผู้พิการ

**Role**: ผู้ลงคะแนนที่ต้องการความช่วยเหลือด้านการเข้าถึง

**Goals**:
- ใช้สิทธิ์ได้เองโดยไม่ต้องเดินทาง
- ใช้งานได้แม้สายตา/การเคลื่อนไหวมีข้อจำกัด

**Pain Points**:
- เดินทางไปคูหาลำบาก
- ตัวอักษรเล็ก, ขั้นตอนซับซ้อนเกินไป

**User Journey**: เปิดระบบด้วย screen reader / ปรับขนาดฟอนต์ → ยืนยันตัวตน → ลงคะแนนด้วย keyboard navigation → confirm → receipt

**Implications**: WCAG 2.1 AA, screen reader, keyboard navigation, high contrast, ปรับขนาดฟอนต์, ภาษาชัดเจน, มีคู่มือ/วิดีโอ

---

## เจ้าหน้าที่ กกต. (อนงค์) — Election Administrator

**Role**: ผู้ดูแลและบริหารจัดการการเลือกตั้ง

**Goals**:
- ตั้งค่า election event, เขต, ผู้สมัคร, กำหนดเวลาเปิด-ปิดหีบ
- monitor real-time (turnout, system health, security) และประกาศผล

**Pain Points**:
- ขาดเครื่องมือ monitor รวมศูนย์
- จัดการเหตุฉุกเฉิน (หยุด/ขยายเวลา) ได้ยาก

**User Journey**: login (สิทธิ์ admin) → ตั้งค่า event → เปิดหีบตามเวลา → monitor dashboard → จัดการเหตุการณ์ → ปิดหีบ → trigger การนับคะแนน → ประกาศผล

**Implications**: RBAC + audit ทุก action ของ admin, dashboard monitoring, emergency controls, separation of duties สำหรับ key การนับคะแนน

---

## ผู้สังเกตการณ์ (วิชัย) — Election Observer

**Role**: ตัวแทนพรรค/NGO/หน่วยงานอิสระที่ตรวจสอบความโปร่งใส

**Goals**:
- เข้าถึง audit trail และ public bulletin board เพื่อ verify กระบวนการ
- verify ผลรวม (universal verifiability) ว่าถูกต้อง

**Pain Points**:
- กระบวนการนับคะแนนแบบเดิมตรวจสอบได้ยาก
- ขาดข้อมูลที่เปิดเผยและตรวจสอบได้

**User Journey**: ขอ/ได้รับ observer access → ดู bulletin board ของ encrypted votes → ตรวจ audit log → ใช้เครื่องมือ verify ผลรวม

**Implications**: observer access (read-only ที่ปลอดภัย), public bulletin board, verifiable tally tools, ไม่ละเมิด ballot secrecy

---

## สื่อมวลชน (ปกรณ์) — Media

**Role**: นักข่าวที่รายงานผลการเลือกตั้ง

**Goals**:
- ดูผลคะแนน real-time แยกตามเขต
- export ข้อมูลไปทำข่าว/วิเคราะห์

**Pain Points**:
- ผลออกช้า, ข้อมูลไม่อยู่ในรูปแบบที่นำไปใช้ได้

**User Journey**: เข้า public dashboard → ดูผล real-time + turnout → (เฟสถัดไป) ดูแผนที่/เปรียบเทียบ → export data

**Implications**: public read-only dashboard, real-time updates, export (เฟสถัดไป), ไม่ต้อง login สำหรับข้อมูลสาธารณะ

---

## Design Implications

- **Architecture**: ต้องมี RBAC แยกบทบาท (voter / กกต. admin / observer / public), separation of duties สำหรับ threshold decryption keys
- **UI/UX**: Accessibility WCAG 2.1 AA เป็นข้อบังคับ, ขั้นตอนลงคะแนน ≤ 5 นาที, รองรับ web/mobile, public dashboard ไม่ต้อง login
- **Data & Privacy**: ballot secrecy + unlinkability (แยก identity ออกจาก vote), PDPA compliance, audit trail ที่เปิดเผยได้โดยไม่เปิดเผยตัวผู้ลงคะแนน
