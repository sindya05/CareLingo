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

/**
 * Factual, deterministic summaries for appointment ACTIONS — generated purely from
 * backend-validated data using language templates. The LLM never generates these facts.
 * Used for: proposals, confirmations, cancellations, reschedules, queue status, errors.
 */
const CLINIC_NAME = 'CareLingo Demo Clinic (KL)';

// Tamil number words for hour/day values
const TA_NUM = {
  1: 'ஒன்று', 2: 'இரண்டு', 3: 'மூன்று', 4: 'நான்கு', 5: 'ஐந்து',
  6: 'ஆறு', 7: 'ஏழு', 8: 'எட்டு', 9: 'ஒன்பது', 10: 'பத்து',
  11: 'பதினொரு', 12: 'பன்னிரண்டு',
  13: 'பதின்மூன்று', 14: 'பதினான்கு', 15: 'பதின்மூன்று', 16: 'பதினாறு',
  17: 'பதினேழு', 18: 'பதினெட்டு', 19: 'பத்தொன்பது', 20: 'இருபது',
  21: 'இருபத்தொன்று', 22: 'இருபத்திரண்டு', 23: 'இருபத்திமூன்று', 24: 'இருபத்திநான்கு',
  25: 'இருபத்தைந்து', 26: 'இருபத்தாறு', 27: 'இருபத்தேழு', 28: 'இருபத்தெட்டு',
  29: 'இருபத்தொன்பது', 30: 'முப்பது', 31: 'முப்பத்தொன்று',
};

/** Convert a 24h time + language into a natural spoken expression (Tamil uses number words). */
function spokenTimeNatural(time, lang) {
  if (!time) return '';
  const m = String(time).trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return String(time);
  let h = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  const halfHour = min === 30;

  if (lang === 'ta') {
    const period = h < 12 ? 'காலை' : h === 12 ? 'மதியம்' : h < 16 ? 'மதியம்' : h < 19 ? 'மாலை' : 'இரவு';
    let h12 = h % 12; if (h12 === 0) h12 = 12;
    const hourWord = TA_NUM[h12] || String(h12);
    // Natural half-hour: "பத்தரை மணி" = 10:30
    if (halfHour) {
      const halfWord = { 1: 'ஒன்றரை', 2: 'இரண்டரை', 3: 'மூன்றரை', 4: 'நான்கரை', 5: 'ஐந்தரை', 6: 'ஆறரை', 7: 'ஏழரை', 8: 'எட்டரை', 9: 'ஒன்பதரை', 10: 'பத்தரை', 11: 'பதினொரரை', 12: 'பன்னிரண்டரை' }[h12] || hourWord;
      return `${period} ${halfWord} மணி`;
    }
    const minWord = min === 0 ? '' : ` ${TA_NUM[min] || min} நிமிடம்`;
    return `${period} ${hourWord} மணி${minWord}`;
  }

  if (lang === 'zh') {
    const period = h < 12 ? '上午' : '下午';
    const h12 = h > 12 ? h - 12 : h;
    const minPart = min === 0 ? '整' : `${min}分`;
    return `${period}${h12}点${minPart}`;
  }

  if (lang === 'ms') {
    const period = h < 12 ? 'pagi' : h === 12 ? 'tengah hari' : h < 16 ? 'tengah hari' : h < 19 ? 'petang' : 'malam';
    const h12 = h % 12 === 0 ? 12 : h % 12;
    const minPart = min === 0 ? '' : `.${min}`;
    return `pukul ${h12}${minPart} ${period}`;
  }

  // English
  const period = h < 12 ? 'AM' : 'PM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const minPart = min === 0 ? '' : `.${min}`;
  return `${h12}${minPart} ${period}`;
}

/** Proposal summary — "I found an appointment with X on DATE at TIME. Shall I book it?" */
function proposalSummary({ doctor, date, time, clinic }, lang) {
  const d = spokenDate(date, lang);
  const t = spokenTimeNatural(time, lang);
  if (lang === 'ms') {
    return `Saya menjumpai temu janji dengan ${doctor || 'doktor'} pada ${d} pukul ${t.replace('pukul ', '')} di ${clinic || CLINIC_NAME}. Adakah anda mahu saya tempah?`;
  }
  if (lang === 'ta') {
    return `${doctor || 'டாக்டர்'} அவர்களுடன் ${d} அன்று ${t} என்ற நேரத்தில் சந்திப்பு கிடைக்கிறது. முன்பதிவு செய்யவா?`;
  }
  if (lang === 'zh') {
    return `${clinic || '诊所'}在${d}${t}有${doctor || '医生'}的预约。要我预约吗？`;
  }
  return `I found an available appointment with ${doctor || 'a doctor'} on ${d} at ${t} at ${clinic || CLINIC_NAME}. Would you like me to book this appointment?`;
}

/** Confirmation summary — "Your appointment is booked. Reference X, DATE at TIME with DOCTOR." */
function bookingConfirmedSummary({ reference, clinic, doctor, department, date, time }, lang) {
  const d = spokenDate(date, lang);
  const t = spokenTimeNatural(time, lang);
  if (lang === 'ms') {
    return `Temu janji anda telah berjaya ditempah. Rujukan ${reference}, ${d} pukul ${t.replace('pukul ', '')} bersama ${doctor || 'doktor'} di ${clinic}.`;
  }
  if (lang === 'ta') {
    return `உங்கள் முன்பதிவு உறுதி செய்யப்பட்டுள்ளது. குறிப்பு எண் ${reference}. ${d} அன்று ${t} ${doctor || ''} உடன் ${clinic} இல்.`;
  }
  if (lang === 'zh') {
    return `您的预约已成功预订。编号${reference}，${d}${t}，${doctor || ''}，${clinic}。`;
  }
  return `Your appointment has been successfully booked. Reference ${reference}, ${d} at ${t} with ${doctor || 'the doctor'} at ${clinic}.`;
}

/** Reschedule summary — "Your appointment has been changed from X to Y." */
function rescheduleDoneSummary({ reference, date, time, doctor, previousDate }, lang) {
  const d = spokenDate(date, lang);
  const t = spokenTimeNatural(time, lang);
  const prev = spokenDate(previousDate, lang);
  if (lang === 'ms') {
    return `Temu janji anda telah ditukar daripada ${prev} ke ${d} pukul ${t.replace('pukul ', '')} bersama ${doctor || 'doktor'}. Rujukan ${reference}.`;
  }
  if (lang === 'ta') {
    return `உங்கள் முன்பதிவு ${prev} இலிருந்து ${d} அன்று ${t} என்ற நேரத்திற்கு மாற்றப்பட்டுள்ளது. குறிப்பு எண் ${reference}.`;
  }
  if (lang === 'zh') {
    return `您的预约已从${prev}更改至${d}${t}，${doctor || ''}。编号${reference}。`;
  }
  return `Your appointment has been changed from ${prev} to ${d} at ${t} with ${doctor || 'the doctor'}. Reference ${reference}.`;
}

/** Cancel summary — "Your appointment on DATE has been cancelled." */
function cancelDoneSummary({ reference, date, time }, lang) {
  const d = spokenDate(date, lang);
  const t = spokenTimeNatural(time, lang);
  if (lang === 'ms') return `Temu janji anda pada ${d} pukul ${t.replace('pukul ', '')} telah dibatalkan. Rujukan ${reference}.`;
  if (lang === 'ta') return `உங்கள் ${d} அன்று ${t} முன்பதிவு ரத்து செய்யப்பட்டுள்ளது. குறிப்பு எண் ${reference}.`;
  if (lang === 'zh') return `您在${d}${t}的预约已取消。编号${reference}。`;
  return `Your appointment on ${d} at ${t} has been cancelled. Reference ${reference}.`;
}

/** Unavailable summary — offers real alternatives. */
function slotTakenSummary({ date, alternatives }, lang) {
  const d = spokenDate(date, lang);
  const altText = (alternatives || []).map((a) => spokenTimeNatural(a, lang)).join(', ');
  if (lang === 'ms') return `Masa pada ${d} tidak tersedia. Masa yang tersedia: ${altText}.`;
  if (lang === 'ta') return `${d} அன்று அந்த நேரம் கிடைக்கவில்லை. கிடைக்கும் நேரங்கள்: ${altText}.`;
  if (lang === 'zh') return `${d}的那个时间不可用。可用时间：${altText}。`;
  return `That time on ${d} is not available. Available times: ${altText}.`;
}

/** Queue status summary. */
function queueSummary(queue, lang) {
  if (!queue.queueOpen) {
    if (lang === 'ms') return 'Giliran belum dibuka hari ini.';
    if (lang === 'ta') return 'இன்று வரிசை இன்னும் திறக்கவில்லை.';
    if (lang === 'zh') return '今天的队列尚未开放。';
    return 'The queue is not open today.';
  }
  const parts = [];
  if (lang === 'ms') {
    if (queue.myNumber) parts.push(`Nombor giliran anda ${queue.myNumber}`);
    parts.push(`kini melayan ${queue.currentServing}`);
    if (queue.patientsAhead != null) parts.push(`${queue.patientsAhead} orang di hadapan`);
    return parts.join(', ') + '.';
  }
  if (lang === 'ta') {
    if (queue.myNumber) parts.push(`உங்கள் வரிசை எண் ${queue.myNumber}`);
    parts.push(`தற்போது ${queue.currentServing} வரிசை`);
    if (queue.patientsAhead != null) parts.push(`உங்களுக்கு முன் ${queue.patientsAhead} பேர்`);
    return parts.join(', ') + '.';
  }
  if (lang === 'zh') {
    if (queue.myNumber) parts.push(`您的号码是${queue.myNumber}`);
    parts.push(`当前叫号${queue.currentServing}`);
    if (queue.patientsAhead != null) parts.push(`前面有${queue.patientsAhead}人`);
    return parts.join('，') + '。';
  }
  if (queue.myNumber) parts.push(`Your number is ${queue.myNumber}`);
  parts.push(`now serving ${queue.currentServing}`);
  if (queue.patientsAhead != null) parts.push(`${queue.patientsAhead} patients ahead of you`);
  return parts.join(', ') + '.';
}

module.exports = {
  spokenDate, spokenTime, appointmentSummary, MONTHS,
  spokenTimeNatural, proposalSummary, bookingConfirmedSummary,
  rescheduleDoneSummary, cancelDoneSummary, slotTakenSummary, queueSummary, CLINIC_NAME,
};

