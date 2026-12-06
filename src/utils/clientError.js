/**
 * Error dari database/sistem tidak boleh dikirim apa adanya ke klien
 * (bisa membocorkan nama tabel, constraint, query, dll).
 * Error buatan aplikasi (new Error('Pesan Indonesia')) aman ditampilkan.
 */
export function isInternalError(err) {
  if (!err) return false;
  if (err.severity) return true; // error PostgreSQL / PGlite
  return typeof err.code === 'string' && /^[0-9A-Z_]{5,}$/.test(err.code);
}

export function safeMessage(err, fallback) {
  if (isInternalError(err)) {
    console.error('[INTERNAL_ERROR]', err);
    return fallback;
  }
  return err?.message || fallback;
}

export default { isInternalError, safeMessage };
