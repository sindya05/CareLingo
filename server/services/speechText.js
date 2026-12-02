/**
 * Language-aware speech text normalisation for CareLingo.
 * Converts structured appointment data into natural spoken sentences per language.
 * Dates, times, numbers and names are converted to natural spoken expressions without
 * changing factual content. No raw JSON, markdown or technical field names are spoken.
 */

const MONTHS = {
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  ms: ['Januari', 'Februari', 'Mac', 'April', 'Mei', 'Jun', 'Julai', 'Ogos', 'September', 'Oktober', 'November', 'Disember'],
  ta: ['ஜனவரி', 'பிப்ரவரி', 'மார்ச்', 'ஏப்ரல்', 'மே', 'ஜூன்', 'ஜூலை', 'ஆகஸ்ட்', 'செப்டெம்பர்', 'அக்டோபர்', 'நவம்பர்', 'டிசம்பர்'],
  zh: ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'],
};

/** Convert "2026-12-20" → "20 December 2026" style per language. Returns input if not ISO. */
function spokenDate(iso, lang) {
  if (!iso) return '';
  const m = String(iso).trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return String(iso); // already natural text
  const [, y, mo, d] = m;
  const month = MONTHS[lang]?.[parseInt(mo, 10) - 1] || MONTHS.en[parseInt(mo, 10) - 1];
  const day = parseInt(d, 10);
  if (lang === 'zh') return `${y}年${parseInt(mo, 10)}月${day}日`;
  if (lang === 'ta') return `${day} ${month} ${y}`;
  return `${day} ${month} ${y}`;
}

/** Convert "14:00" → "2 PM" style per language. Returns input if not 24h. */
function spokenTime(time, lang) {
  if (!time) return '';
  const m = String(time).trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return String(time);
  let h = parseInt(m[1], 10);
  const min = m[2];
  if (lang === 'zh') {
    const period = h < 12 ? '上午' : '下午';
    const h12 = h > 12 ? h - 12 : h;
    return `${period}${h12}点${min === '00' ? '' : parseInt(min, 10) + '分'}`;
  }
  const period = h < 12 ? (lang === 'ms' ? 'pagi' : lang === 'ta' ? 'காலை' : 'AM') : (h === 12 ? (lang === 'ms' ? 'tengah hari' : lang === 'ta' ? 'மதியம்' : 'PM') : (h < 19 ? (lang === 'ms' ? 'petang' : lang === 'ta' ? 'மாலை' : 'PM') : (lang === 'ms' ? 'malam' : lang === 'ta' ? 'இரவு' : 'PM')));
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const minPart = min === '00' ? '' : (lang === 'ta' ? ` ${parseInt(min, 10)} நிமிடம்` : `.${min}`);
  if (lang === 'ta') return `${h12} ${period === 'காலை' ? 'மணி காலை' : period}${minPart}`;
  return `${h12}${minPart} ${period}`;
}

/** Build a natural spoken summary of an appointment per language. */
function appointmentSummary(fields, lang) {
  const f = fields || {};
  const parts = [];
  const hospital = f.hospitalName || '';
  const date = spokenDate(f.confirmedDateIso || f.date, lang);
  const time = spokenTime(f.time, lang);
  if (lang === 'ms') {
    if (hospital) parts.push(`Temu janji anda di ${hospital}`);
    if (date) parts.push(`pada ${date}`);
    if (time) parts.push(`pukul ${time}`);
    if (f.department) parts.push(`di jabatan ${f.department}`);
    if (f.doctorName) parts.push(`bersama ${f.doctorName}`);
    if (f.reference) parts.push(`nombor rujukan ${f.reference}`);
    if (f.instructions) parts.push(`Nota: ${f.instructions}`);
    return parts.join(', ') + '.';
  }
  if (lang === 'ta') {
    if (hospital) parts.push(`உங்கள் சந்திப்பு ${hospital} இல்`);
    if (date) parts.push(`${date} அன்று`);
    if (time) parts.push(`நேரம் ${time}`);
    if (f.department) parts.push(`${f.department} துறையில்`);
    if (f.doctorName) parts.push(`${f.doctorName} அவர்களுடன்`);
    if (f.reference) parts.push(`குறிப்பு எண் ${f.reference}`);
    if (f.instructions) parts.push(`குறிப்பு: ${f.instructions}`);
    return parts.join('. ') + '.';
  }
  if (lang === 'zh') {
    if (hospital) parts.push(`您的预约在${hospital}`);
    if (date) parts.push(`${date}`);
    if (time) parts.push(`${time}`);
    if (f.department) parts.push(`${f.department}`);
    if (f.doctorName) parts.push(`与${f.doctorName}医生`);
    if (f.reference) parts.push(`编号${f.reference}`);
    if (f.instructions) parts.push(`注意：${f.instructions}`);
    return parts.join('，') + '。';
  }
  // English default
  if (hospital) parts.push(`Your appointment is at ${hospital}`);
  if (date) parts.push(`on ${date}`);
  if (time) parts.push(`at ${time}`);
  if (f.department) parts.push(`in the ${f.department} department`);
  if (f.doctorName) parts.push(`with ${f.doctorName}`);
  if (f.reference) parts.push(`reference ${f.reference}`);
  if (f.instructions) parts.push(`Note: ${f.instructions}`);
  return parts.join(', ').replace(', Note:', '. Note:') + '.';
}

module.exports = { spokenDate, spokenTime, appointmentSummary, MONTHS };
