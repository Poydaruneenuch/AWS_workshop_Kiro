---
inclusion: always
---

# Product Steering — online-election-system

## Summary
- **Product**: ระบบเลือกตั้งออนไลน์ (e-Voting) สำหรับผู้ว่าฯ กทม. และ สก.
- **Users**: ประชาชนผู้มีสิทธิ์, ผู้สูงอายุ/ผู้พิการ, เจ้าหน้าที่ กกต., ผู้สังเกตการณ์, สื่อมวลชน
- **Type/Scope**: Greenfield / New product

## Overview
กรุงเทพมหานครต้องการระบบเลือกตั้งออนไลน์สำหรับเลือกตั้งผู้ว่าราชการ กทม. และสมาชิกสภา กทม. (สก.) เพื่อเพิ่มความสะดวก ลดต้นทุน และเพิ่มอัตราการมีส่วนร่วม โดยระบบต้องปลอดภัย โปร่งใส ตรวจสอบได้ และรองรับผู้มีสิทธิ์ 4-5 ล้านคน เป็นช่องทางเพิ่มเติม (hybrid) จากคูหาปกติ

## Problem Statement
- voter turnout ยังไม่ถึงเป้าหมายจากความไม่สะดวกในการเดินทางไปคูหา
- ผู้อยู่นอกพื้นที่ทะเบียนบ้านเดินทางกลับมาใช้สิทธิ์ลำบาก
- ต้นทุนจัดเลือกตั้งสูง (คูหา บุคลากร วัสดุ การนับคะแนน)
- การนับคะแนนช้าและเสี่ยง human error
- ผู้พิการ/ผู้สูงอายุมีอุปสรรคในการเดินทาง
- ขาดความโปร่งใสในกระบวนการนับคะแนน

## Target Users
- **ประชาชนผู้มีสิทธิเลือกตั้ง**: ลงคะแนน — ต้องการความสะดวก ปลอดภัย จากที่ไหนก็ได้
- **ผู้สูงอายุ/ผู้พิการ**: ลงคะแนน — ต้องการ accessible ไม่ต้องเดินทาง
- **เจ้าหน้าที่ กกต.**: บริหารจัดการเลือกตั้ง — monitor, จัดการ, ประกาศผล
- **ผู้สังเกตการณ์**: ตรวจสอบความโปร่งใส — verify กระบวนการ
- **สื่อมวลชน**: รายงานผล — ดูผล real-time, export data

## Key Features
- **Voter Registration & Verification**: ตรวจสอบสิทธิ์จากทะเบียนราษฎร์, ยืนยันตัวตน Digital ID, ป้องกันลงคะแนนซ้ำ (real-time check กับคูหากลาง + fallback)
- **Identity Verification**: Multi-factor Digital ID (ThaiD/NDID) + OTP, ล็อกบัญชีเมื่อยืนยันผิดหลายครั้ง
- **Ballot System**: บัตรเลือกผู้ว่าฯ (1 คน) + บัตรเลือก สก. ตามเขต, ตัวเลือก "ไม่ประสงค์ลงคะแนน"
- **Voting Process**: เปิด-ปิดหีบตามเวลา, ลงคะแนนผ่าน web, review & confirm, receipt
- **Vote Encryption**: end-to-end encryption, unlinkability, immutable append-only log
- **Vote Counting & Results**: นับด้วย threshold decryption, แยกผลตามเขต, individual + universal verifiability
- **Audit & Transparency**: audit trail, public bulletin board, observer access
- **Election Administration**: จัดการผู้สมัคร, เขต, กำหนดเวลา, monitor + emergency controls
- **Public Dashboard**: ผล real-time (Phase 1); แผนที่/เปรียบเทียบ/export (Phase 2)

## Domain Language
| Term | Definition | Example |
|------|-----------|---------|
| ผู้ว่าฯ กทม. | ผู้ว่าราชการกรุงเทพมหานคร เลือกได้ 1 คนทั้ง กทม. | บัตรผู้ว่าฯ |
| สก. | สมาชิกสภากรุงเทพมหานคร เลือกตามเขต (1-3 คน) | บัตร สก. เขต |
| Ballot | บัตรเลือกตั้งอิเล็กทรอนิกส์ | บัตรผู้ว่าฯ, บัตร สก. |
| Unlinkability | การแยก identity ออกจากเนื้อหาบัตร | กันโยงตัวผู้ลงคะแนนกับ vote |
| Threshold Decryption | ถอดรหัสผลต้องใช้ key หลายฝ่ายรวมกัน | นับคะแนนหลังปิดหีบ |
| Voting Receipt | หลักฐานการลงคะแนนที่ไม่เปิดเผยเนื้อหาบัตร | ใบยืนยันหลังลงคะแนน |
| Digital ID | ระบบยืนยันตัวตนดิจิทัล | ThaiD / NDID |

## Success Criteria
- System uptime วันเลือกตั้ง: > 99.99%
- Voting transaction time: < 5 วินาที
- Concurrent users: > 500,000
- Voter turnout increase: +10-15%
- Online adoption rate: > 30%
- Zero vote loss: 100%
- Identity verification success: > 95%
- Critical security incidents: 0

## Constraints & Assumptions
- **Constraints**: สอดคล้องกับ พ.ร.บ. เลือกตั้ง, ต้องผ่านรับรอง กกต., PDPA compliant, WCAG 2.1 AA
- **Assumptions**: เป็นช่องทางเพิ่มเติม (hybrid); ต้องลงทะเบียน online ล่วงหน้า; เชื่อมต่อทะเบียนราษฎร์ + Digital ID; กทม. 50 เขต; ผู้มีสิทธิ์ 4-5 ล้านคน, online 30-50%

## Project Type
- **Type**: Greenfield
- **Scope**: New product
