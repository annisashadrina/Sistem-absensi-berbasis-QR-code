import config from '../config.js';

/**
 * Helper tanggal & jam yang SELALU memakai zona waktu aplikasi
 * (config.timezone, default Asia/Jakarta) - bukan zona waktu mesin server.
 * Dengan begitu tanggal absensi dan status "terlambat" tetap benar walau
 * server berjalan di UTC (mis. Docker tanpa TZ).
 */

const dateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: config.timezone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
});

const timeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: config.timezone,
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23'
});

/** YYYY-MM-DD menurut zona waktu aplikasi */
export function getLocalDateString(date = new Date()) {
  return dateFormatter.format(date);
}

/** HH:mm:ss menurut zona waktu aplikasi */
export function getLocalTimeString(date = new Date()) {
  return timeFormatter.format(date);
}

/** Tambah/kurangi hari pada string YYYY-MM-DD */
export function addDaysToDateString(ymd, days) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Hari dalam minggu ISO: 1=Senin ... 7=Minggu */
export function isoWeekday(ymd) {
  const day = new Date(`${ymd}T00:00:00Z`).getUTCDay();
  return day === 0 ? 7 : day;
}

/** Apakah tanggal ini hari kerja (bukan hari non-kerja dan bukan libur)? */
export function isWorkingDay(ymd) {
  return config.workDays.includes(isoWeekday(ymd)) && !config.holidays.has(ymd);
}

export default {
  getLocalDateString,
  getLocalTimeString,
  addDaysToDateString,
  isoWeekday,
  isWorkingDay
};
