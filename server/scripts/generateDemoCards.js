// Generate all demo appointment cards (fictional data)
const fs = require('fs');
const cards = {
  'card-en.svg': { header: 'HOSPITAL SEJAHTERA', sub: 'DEMONSTRATION CARD — FICTIONAL DATA', body: ['Patient: Ali Bin Abu (DEMO)', 'Date: 20 December 2026', 'Time: 10:30 AM', 'Department: Cardiology', 'Doctor: Dr. Lim Wei Ming', 'Ref: HS-2026-88412 · Room 3B'] },
  'card-ms.svg': { header: 'HOSPITAL SEJAHTERA', sub: 'KAD TEMU JANJI — DATA DEMO', body: ['Pesakit: Siti Aminah (DEMO)', 'Tarikh: 15 Januari 2027', 'Masa: 2:30 PM', 'Jabatan: Orthopaedics', 'Doktor: Dr. Priya Nair', 'Rujukan: HS-2027-10233 · Kaunter 1'] },
  'card-bilingual.svg': { header: 'HOSPITAL SEJAHTERA / 中央医院', sub: 'DEMONSTRATION CARD — DUAL LANGUAGE', body: ['Patient / 病人: Lim Mei Ling (DEMO)', 'Date / 日期: 8 February 2027', 'Time / 时间: 11:00 AM', 'Department / 科室: General Practice', 'Doctor / 医生: Dr. Aisyah Tan', 'Ref / 编号: HS-2027-55210 · Room 2A'] },
  'card-ta.svg': { header: 'செஜத்தர மருத்துவமனை', sub: 'மாதிரி அட்டை — DEMO', body: ['நோயாளி: ராமசாமி (DEMO)', 'தேதி: 3 மார்ச் 2027', 'நேரம்: காலை 9:30', 'துறை: இரத்த பரிசோதனை', 'மருத்துவர்: டாக்டர் ராஜன் குமார்', 'குறிப்பு: HS-2027-77401 · அறை 1C'] },
  'card-zh.svg': { header: '塞查特拉医院', sub: '示范卡 — 虚构数据', body: ['病人：陈美玲（演示）', '日期：2027年4月6日', '时间：下午3:00', '科室：皮肤科', '医生：林伟明医生', '编号：HS-2027-31820 · 诊室4A'] },
  'card-missing.svg': { header: 'HOSPITAL SEJAHTERA', sub: 'DEMONSTRATION CARD — INCOMPLETE', body: ['Patient: Test Patient (DEMO)', 'Date: 25 January 2027', 'Department: General Practice', '(No time, doctor or reference)'] },
  'card-handwritten.svg': { header: 'HOSPITAL SEJAHTERA', sub: 'DEMONSTRATION CARD — HANDWRITTEN', body: ['Patient: Devi (DEMO)', 'Date: 12 February 2027', 'Time: 9 AM', 'Dept: Pharmacy pickup', 'Note: bring old medication list'] },
  'card-ambiguous.svg': { header: 'HOSPITAL SEJAHTERA', sub: 'DEMONSTRATION CARD — AMBIGUOUS DATE', body: ['Patient: Demo Person', 'Date: 7/3 (no year given)', 'Time: 1:15 PM', 'Department: Follow-up review', 'Ref: HS-0000-00000'] },
};
for (const [file, { header, sub, body }] of Object.entries(cards)) {
  const rows = body.map((t, i) => `  <text x="40" y="${150 + i * 35}" font-family="Arial" font-size="22" fill="#0f172a">${t}</text>`).join('\n');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400" viewBox="0 0 640 400">
  <rect width="640" height="400" fill="#f0f9ff" stroke="#0369a1" stroke-width="6" rx="18"/>
  <rect x="0" y="0" width="640" height="70" fill="#0369a1" rx="18"/>
  <text x="320" y="45" font-family="Arial" font-size="26" font-weight="bold" fill="#fff" text-anchor="middle">${header}</text>
  <text x="40" y="110" font-family="Arial" font-size="18" fill="#b45309">${sub}</text>
${rows}
</svg>`;
  fs.writeFileSync(file, svg);
}
console.log(Object.keys(cards).length + ' demo cards generated');
