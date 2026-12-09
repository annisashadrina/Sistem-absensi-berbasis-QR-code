import dotenv from "dotenv";
dotenv.config();

// Normalisasi jam dari .env ("08:00" -> "08:00:00") agar perbandingan string konsisten
function normalizeClock(value, fallback) {
  const m = String(value ?? "").trim().match(/^([01]?\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/);
  if (!m) return fallback;
  return `${m[1].padStart(2, "0")}:${m[2]}:${m[3] || "00"}`;
}

// Zona waktu yang dipakai SEMUA perhitungan tanggal/jam absensi.
// Tidak bergantung pada zona waktu mesin server.
function resolveTimezone(value) {
  const tz = String(value || "Asia/Jakarta").trim();
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: tz });
    return tz;
  } catch {
    console.warn(`[CONFIG] APP_TIMEZONE "${tz}" tidak valid, memakai Asia/Jakarta.`);
    return "Asia/Jakarta";
  }
}

// Hari kerja, ISO weekday: 1=Senin ... 7=Minggu. Default Senin-Sabtu.
function parseWorkDays(value) {
  const days = String(value ?? "1,2,3,4,5,6")
    .split(",")
    .map((d) => parseInt(d.trim(), 10))
    .filter((d) => Number.isInteger(d) && d >= 1 && d <= 7);
  return days.length ? [...new Set(days)] : [1, 2, 3, 4, 5, 6];
}

// Hari libur (YYYY-MM-DD, dipisah koma)
function parseHolidays(value) {
  return new Set(
    String(value ?? "")
      .split(",")
      .map((d) => d.trim())
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)),
  );
}

export const config = {
  port: parseInt(process.env.PORT || "1116", 10),
  nodeEnv: process.env.NODE_ENV || "development",
  sessionSecret: process.env.SESSION_SECRET || "absensi_secret_key_2026",
  appUrl: process.env.APP_URL || "http://localhost:1116",
  officeName: process.env.OFFICE_NAME || "SMP Al Falah Assalam Tropodo",
  checkInLimit: normalizeClock(process.env.CHECK_IN_LIMIT, "07:00:00"),
  checkInEnd: normalizeClock(process.env.CHECK_IN_END, "07:30:00"),
  checkOutStart: normalizeClock(process.env.CHECK_OUT_START, "15:00:00"),
  timezone: resolveTimezone(process.env.APP_TIMEZONE),
  schoolLatitude: Number(process.env.SCHOOL_LATITUDE ?? -7.3554),
  schoolLongitude: Number(process.env.SCHOOL_LONGITUDE ?? 112.7560),
  attendanceRadiusMeters: Number(process.env.ATTENDANCE_RADIUS_METERS ?? 100),
  workDays: parseWorkDays(process.env.WORK_DAYS),
  holidays: parseHolidays(process.env.HOLIDAYS),
  qrIntervalSeconds: 5,
  sessionMaxAgeDays: 30,

  // Rate limiting login (hanya menghitung login yang gagal)
  loginMaxAttemptsPerAccount: Math.max(
    1,
    parseInt(process.env.LOGIN_MAX_ATTEMPTS || "5", 10) || 5,
  ),
  loginMaxAttemptsPerIp: Math.max(
    1,
    parseInt(process.env.LOGIN_MAX_ATTEMPTS_PER_IP || "20", 10) || 20,
  ),
  loginWindowMs:
    Math.max(1, parseInt(process.env.LOGIN_WINDOW_MINUTES || "15", 10) || 15) *
    60 *
    1000,

  // Kepercayaan terhadap header X-Forwarded-For (reverse proxy / tunnel).
  // "loopback" = percaya hanya jika koneksi datang dari mesin ini
  // (cocok untuk cloudflared / nginx di server yang sama).
  // Isi "false" jika server diakses langsung tanpa proxy.
  trustProxy: process.env.TRUST_PROXY ?? "loopback",
  qrTokenRetentionDays: Math.max(
    1,
    parseInt(process.env.QR_TOKEN_RETENTION_DAYS || "3", 10) || 3,
  ),
  purgeIntervalHours: Math.max(
    1,
    parseInt(process.env.PURGE_INTERVAL_HOURS || "6", 10) || 6,
  ),
};

export default config;
