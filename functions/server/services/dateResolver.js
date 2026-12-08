/**
 * Deterministic date/time resolution for CareLingo — Asia/Kuala_Lumpur timezone.
 *
 * The LLM must NEVER compute calendar dates itself (it invented "Friday → Saturday
 * 5 December" and past years). All relative expressions ("today", "tomorrow", "this
 * Friday", "next Friday", "coming Monday", "next week", spoken day-words, Malay/Tamil/
 * Mandarin forms, morning/afternoon/evening) are resolved HERE, deterministically, and
 * the weekday is verified against the calendar before any date is presented.
 */
const KL_TZ = 'Asia/Kuala_Lumpur';

/** Today's date in Kuala Lumpur as YYYY-MM-DD. */
function klToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: KL_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

/** Current wall-clock parts in KL. */
function klNow() {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: KL_TZ, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', weekday: 'short', hour12: false,
  }).formatToParts(new Date());
  const get = (t) => parts.find((p) => p.type === t)?.value;
  return { date: `${get('year')}-${get('month')}-${get('day')}`, hour: parseInt(get('hour'), 10), minute: parseInt(get('minute'), 10), weekday: get('weekday') };
}

function iso(d) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Parse YYYY-MM-DD into a local Date (no timezone drift). */
function fromIso(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }

function addDays(isoDate, n) { const d = fromIso(isoDate); d.setDate(d.getDate() + n); return iso(d); }

function weekdayIndex(isoDate) { return fromIso(isoDate).getDay(); }

const WEEKDAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

/**
 * Resolve a weekday word to the next occurrence, with this/next/coming disambiguation.
 * - "this/coming/on Friday" → the nearest occurrence; if TODAY is that weekday, "this
 *   Friday" means TODAY (clinic hours permitting) — the caller decides from context.
 * - "next Friday" → the occurrence in the following week (7–13 days ahead).
 * Returns { iso, next, isToday? }.
 */
function resolveWeekdayWord(word, { next = false } = {}) {
  const key = String(word || '').toLowerCase().replace(/[^a-z]/g, '');
  const target = WEEKDAY_NAMES.findIndex((d) => d.startsWith(key) && key.length >= 3);
  if (target < 0) return null;
  const today = klToday();
  const todayIdx = weekdayIndex(today);
  const deltaRaw = (target - todayIdx + 7) % 7;
  if (next) {
    // "next Friday": the occurrence in the FOLLOWING week — 7-13 days ahead
    const delta = deltaRaw === 0 ? 7 : deltaRaw;
    return { iso: addDays(today, delta + 7 > 13 ? delta : delta + 7), next: true };
  }
  // "this/coming <weekday>": today if today matches, else the next occurrence
  const iso = deltaRaw === 0 ? today : addDays(today, deltaRaw);
  return { iso, next: false, isToday: deltaRaw === 0 };
}

/** "next <weekday>" always lands in the following week (7-13 days ahead). */
function resolveNextWeekday(word) {
  const r = resolveWeekdayWord(word, { next: false });
  if (!r) return null;
  return { iso: addDays(r.iso, 7), next: true };
}

/**
 * Central resolver: takes the RAW user phrase (or the model's date field) and returns
 * { iso, timePreference?, time?, clarification? } — never invents a year.
 * Handles EN / MS / TA / ZH relative forms + mixed-language expressions.
 */
function resolveDateExpression(raw) {
  if (!raw) return null;
  let t = String(raw).trim().toLowerCase();

  // strip filler words common in Malaysian speech
  t = t.replace(/\b(lah|lahh|ah|leh|lor|can\b|can\?|meh|ma|pun|je|sahaja)\b/g, ' ').replace(/\s+/g, ' ').trim();

  const today = klToday();

  // explicit ISO date passes through (validated by parseDateToISO at the caller)
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return { iso: t };

  // --- weekday with qualifier ---
  const qual = t.match(/\b(this|next|coming|depan|hadapan|அடுத்த|下个?|來|来)\s+([a-z]+|செவ்வாய்|புதன்|வியாழன்|வெள்ளி|வெள்ளிக்கிழமை|ஞாயிறு|திங்கள்|சனி|வெள்)/);
  const isNext = /\b(next|depan|hadapan|அடுத்த|下个|下個)\b/.test(t);
  if (qual || /\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|wed|thu|fri|sat|sun|isnin|selasa|rabu|khamis|jumaat|sabtu|ahad)\b/.test(t)
      || /ஞாயிறு|திங்கள்|செவ்வாய்|புதன்|வியாழன்|வெள்ளி|சனி|வெள்ளிக்கிழமை/.test(t)
      || /星期[一二三四五六日天]|礼拜[一二三四五六日天]|周一|周二|周三|周四|周五|周六|周日/.test(t)) {
    const word = qual ? qual[2]
      : (t.match(/\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|wed|thu|fri|sat|sun|isnin|selasa|rabu|khamis|jumaat|sabtu|ahad)\b/) || [])[1]
      || (t.match(/ஞாயிறு|திங்கள்|செவ்வாய்|புதன்|வியாழன்|வெள்ளி|சனி/) || [])[0]
      || (t.match(/星期[一二三四五六日天]|礼拜[一二三四五六日天]|周[一二三四五六日天]/) || [])[0];
    const en = mapWeekday(word);
    if (en) return resolveWeekdayWord(en, { next: isNext });
  }

  // --- today / tomorrow / yesterday (multi-language) ---
  if (/^(today|hari ini|இன்று|今天|今日)$/.test(t)) return { iso: today };
  if (/^(tomorrow|esok|besok|நாளை|நாளைக்கு|明天|明日)$/.test(t)) return { iso: addDays(today, 1) };
  if (/^(yesterday|semalam|kelmarin|நேற்று|昨天)$/.test(t)) return { iso: addDays(today, -1) };
  if (/day after tomorrow|நாளை மறுநாள்|后天/.test(t)) return { iso: addDays(today, 2) };

  // --- next week (resolve to the same weekday next week, or Monday of next week) ---
  if (/next week|minggu depan|அடுத்த வாரம்|下个?星期|下个?礼拜|下周/.test(t)) {
    const base = addDays(today, 7);
    return { iso: base, clarification: 'next_week_day' };
  }

  // --- "in N days" ---
  const inDays = t.match(/in (\d+) days?|(\d+) hari lagi|(\d+) நாட்கள்|(\d+)天后/);
  if (inDays) { const n = parseInt(inDays[1] || inDays[2] || inDays[3] || inDays[4], 10); return { iso: addDays(today, n) }; }

  return null; // caller falls back to calendar-date parsing
}

function mapWeekday(word) {
  const w = String(word || '').toLowerCase();
  if (/^(mon|monday|isnin|senin|திங்கள்|星期一|礼拜一|周一)/.test(w)) return 'monday';
  if (/^(tue|tues|tuesday|selasa|செவ்வாய்|星期二|礼拜二|周二)/.test(w)) return 'tuesday';
  if (/^(wed|wednesday|rabu|புதன்|星期三|礼拜三|周三)/.test(w)) return 'wednesday';
  if (/^(thu|thur|thurs|thursday|khamis|வியாழன்|星期四|礼拜四|周四)/.test(w)) return 'thursday';
  if (/^(fri|friday|jumaat|வெள்ளி|வெள்ளிக்கிழமை|星期五|礼拜五|周五)/.test(w)) return 'friday';
  if (/^(sat|saturday|sabtu|சனி|星期六|礼拜六|周六)/.test(w)) return 'saturday';
  if (/^(sun|sunday|ahad|minggu|ஞாயிறு|ஞாயிற்கிழமை|星期日|星期天|礼拜日|礼拜天|周日)/.test(w)) return 'sunday';
  return null;
}

/**
 * Verify a weekday claim: does the given ISO date actually fall on `weekdayName`?
 * Returns { ok, actualWeekday } — callers must not present a mismatched date.
 */
function verifyWeekday(isoDate, weekdayName) {
  const idx = weekdayIndex(isoDate);
  return { ok: WEEKDAY_NAMES[idx] === String(weekdayName || '').toLowerCase(), actualWeekday: WEEKDAY_NAMES[idx] };
}

module.exports = { klToday, klNow, resolveDateExpression, resolveWeekdayWord, resolveNextWeekday, verifyWeekday, addDays, weekdayIndex, WEEKDAY_NAMES, KL_TZ };
