import config from '../config.js';

/**
 * RATE LIMITER LOGIN (in-memory, tanpa dependensi tambahan)
 *
 * Dua lapis pembatasan, keduanya hanya menghitung login yang GAGAL:
 *
 *  1. Per IP + akun  : maks. `loginMaxAttemptsPerAccount` gagal / jendela waktu
 *     -> menghentikan tebak-tebak password pada satu akun dari satu perangkat.
 *  2. Per IP (semua akun): maks. `loginMaxAttemptsPerIp` gagal / jendela waktu
 *     -> menghentikan credential stuffing / mencoba banyak akun dari satu IP.
 *
 * Jika login berhasil, counter IP + akun tersebut direset.
 * Saat terblokir, server membalas HTTP 429 + header Retry-After.
 *
 * Catatan:
 * - Data disimpan di memori proses: hilang saat server restart dan tidak
 *   dibagi antar-instance. Cukup untuk deployment satu proses (seperti
 *   proyek ini). Untuk multi-instance, pindahkan ke Redis/DB.
 * - Pastikan `trust proxy` benar (lihat TRUST_PROXY di .env), jika tidak,
 *   semua pengguna di balik reverse proxy / Cloudflare Tunnel akan terlihat
 *   memiliki IP yang sama.
 */

const buckets = new Map(); // key -> { count, resetAt }

function now() {
  return Date.now();
}

function getBucket(key) {
  const bucket = buckets.get(key);
  if (!bucket) return null;
  if (bucket.resetAt <= now()) {
    buckets.delete(key);
    return null;
  }
  return bucket;
}

function hit(key, windowMs) {
  const bucket = getBucket(key);
  if (bucket) {
    bucket.count += 1;
    return bucket;
  }
  const fresh = { count: 1, resetAt: now() + windowMs };
  buckets.set(key, fresh);
  return fresh;
}

function normalizeIdentifier(identifier) {
  return String(identifier ?? '').trim().toLowerCase().slice(0, 150);
}

function clientIp(req) {
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function keysFor(req) {
  const ip = clientIp(req);
  const identifier = normalizeIdentifier(req.body?.identifier);
  return {
    ipKey: `ip:${ip}`,
    accountKey: `acct:${ip}:${identifier}`
  };
}

// Bersihkan bucket kadaluwarsa agar memori tidak membengkak
const cleanupTimer = setInterval(() => {
  const t = now();
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= t) buckets.delete(key);
  }
}, 60 * 1000);
cleanupTimer.unref?.();

/**
 * Middleware: tolak request jika IP / akun sudah melewati batas.
 * Pasang SEBELUM handler login.
 */
export function loginRateLimit(req, res, next) {
  const { ipKey, accountKey } = keysFor(req);

  const ipBucket = getBucket(ipKey);
  const accountBucket = getBucket(accountKey);

  const blocked = [
    ipBucket && ipBucket.count >= config.loginMaxAttemptsPerIp ? ipBucket : null,
    accountBucket && accountBucket.count >= config.loginMaxAttemptsPerAccount ? accountBucket : null
  ].filter(Boolean);

  if (blocked.length === 0) return next();

  const resetAt = Math.max(...blocked.map(b => b.resetAt));
  const retryAfterSec = Math.max(1, Math.ceil((resetAt - now()) / 1000));
  const retryAfterMin = Math.ceil(retryAfterSec / 60);

  res.set('Retry-After', String(retryAfterSec));
  return res.status(429).json({
    success: false,
    error: 'TOO_MANY_ATTEMPTS',
    retryAfterSeconds: retryAfterSec,
    message: `Terlalu banyak percobaan login. Silakan coba lagi dalam ${retryAfterMin} menit.`
  });
}

/** Catat 1 kali login gagal. Panggil saat kredensial salah. */
export function recordLoginFailure(req) {
  const { ipKey, accountKey } = keysFor(req);
  hit(ipKey, config.loginWindowMs);
  hit(accountKey, config.loginWindowMs);
}

/** Reset counter akun ini setelah login berhasil. */
export function resetLoginFailures(req) {
  const { accountKey } = keysFor(req);
  buckets.delete(accountKey);
}

/** Hanya untuk pengujian. */
export function _clearAllLoginBuckets() {
  buckets.clear();
}

export default { loginRateLimit, recordLoginFailure, resetLoginFailures };
