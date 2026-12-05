import dotenv from "dotenv";
dotenv.config();

export const config = {
  port: parseInt(process.env.PORT || "1116", 10),
  nodeEnv: process.env.NODE_ENV || "development",
  sessionSecret: process.env.SESSION_SECRET || "absensi_secret_key_2026",
  appUrl: process.env.APP_URL || "http://localhost:1116",
  officeName: process.env.OFFICE_NAME || "SMP Al Falah Assalam Tropodo",
  checkInLimit: process.env.CHECK_IN_LIMIT || "08:00:00",
  checkOutStart: process.env.CHECK_OUT_START || "16:00:00",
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
