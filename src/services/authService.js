import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { getDb } from '../../db/index.js';
import config from '../config.js';

/**
 * Error khusus kegagalan autentikasi. Pesannya aman ditampilkan ke klien.
 * Error lain (DB, bug, dll.) TIDAK boleh dikirim apa adanya ke klien.
 */
export class AuthError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AuthError';
  }
}

// Satu pesan yang sama untuk SEMUA kegagalan kredensial, supaya penyerang
// tidak bisa tahu apakah NIK/email-nya yang salah atau password-nya.
export const INVALID_CREDENTIALS_MESSAGE = 'NIK/Email atau kata sandi salah.';

// Hash palsu untuk menyamakan waktu respons saat akun tidak ditemukan
// (mencegah user enumeration lewat perbedaan waktu bcrypt).
const DUMMY_PASSWORD_HASH = bcrypt.hashSync('dummy-password-for-timing-safety', 10);

export function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export async function login(identifier, password, clientInfo = {}) {
  const db = await getDb();

  // Cari berdasarkan NIK (employee_number) atau email
  const query = `
    SELECT e.*, d.name as department_name, d.code as department_code
    FROM employees e
    LEFT JOIN departments d ON e.department_id = d.id
    WHERE (e.employee_number = $1 OR e.email = $1)
  `;
  const result = await db.query(query, [identifier]);

  const employee = result.rows[0] || null;

  // Selalu jalankan bcrypt (meski akun tidak ada) agar waktu respons seragam.
  const hashToCompare = employee ? employee.password_hash : DUMMY_PASSWORD_HASH;
  const isPasswordValid = await bcrypt.compare(password, hashToCompare);

  if (!employee || !isPasswordValid) {
    // Catat percobaan gagal (employee_id terisi hanya jika akun memang ada).
    // Detail "akun ada / tidak" hanya masuk audit log internal, tidak ke klien.
    try {
      await db.query(`
        INSERT INTO audit_logs (employee_id, action, ip_address, user_agent, metadata)
        VALUES ($1, 'LOGIN_FAILED', $2, $3, $4)
      `, [
        employee ? employee.id : null,
        clientInfo.ip || null,
        clientInfo.userAgent || null,
        JSON.stringify({ reason: employee ? 'WRONG_PASSWORD' : 'UNKNOWN_ACCOUNT' })
      ]);
    } catch (logErr) {
      console.error('[LOGIN_AUDIT_ERROR]', logErr.message);
    }
    throw new AuthError(INVALID_CREDENTIALS_MESSAGE);
  }

  // Status akun baru diperiksa SETELAH password terbukti benar, jadi pesan ini
  // tidak bisa dipakai orang asing untuk mengecek keberadaan akun.
  if (employee.status !== 'ACTIVE') {
    throw new AuthError('Akun Anda tidak aktif. Silakan hubungi bagian SDM.');
  }

  // Buat random cryptographically secure session token
  const rawSessionToken = crypto.randomBytes(32).toString('hex');
  const sessionTokenHash = hashToken(rawSessionToken);

  // Expiration 30 hari untuk persistent session
  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + config.sessionMaxAgeDays);

  await db.query(`
    INSERT INTO sessions (employee_id, session_token_hash, expires_at)
    VALUES ($1, $2, $3)
  `, [employee.id, sessionTokenHash, expiresAt.toISOString()]);

  // Catat ke audit_logs
  await db.query(`
    INSERT INTO audit_logs (employee_id, action, ip_address, user_agent, metadata)
    VALUES ($1, 'LOGIN', $2, $3, $4)
  `, [employee.id, clientInfo.ip || null, clientInfo.userAgent || null, JSON.stringify({ role: employee.role })]);

  return {
    employee: {
      id: employee.id,
      employee_number: employee.employee_number,
      name: employee.name,
      email: employee.email,
      department_name: employee.department_name,
      department_code: employee.department_code,
      position: employee.position,
      role: employee.role
    },
    rawSessionToken,
    expiresAt
  };
}

export async function verifySession(rawSessionToken) {
  if (!rawSessionToken) return null;
  const db = await getDb();
  const tokenHash = hashToken(rawSessionToken);

  const query = `
    SELECT s.id as session_id, s.expires_at, s.revoked_at,
           e.id, e.employee_number, e.name, e.email, e.role, e.position, e.status,
           d.name as department_name, d.code as department_code
    FROM sessions s
    JOIN employees e ON s.employee_id = e.id
    LEFT JOIN departments d ON e.department_id = d.id
    WHERE s.session_token_hash = $1
  `;
  const result = await db.query(query, [tokenHash]);

  if (result.rows.length === 0) return null;

  const row = result.rows[0];

  // Cek apakah session sudah dicabut atau kadaluwarsa
  if (row.revoked_at || new Date(row.expires_at) < new Date() || row.status !== 'ACTIVE') {
    return null;
  }

  // Update last_used_at secara asynchronous tanpa blocking
  db.query(`UPDATE sessions SET last_used_at = CURRENT_TIMESTAMP WHERE id = $1`, [row.session_id]).catch(() => {});

  return {
    id: row.id,
    employee_number: row.employee_number,
    name: row.name,
    email: row.email,
    role: row.role,
    position: row.position,
    department_name: row.department_name,
    department_code: row.department_code
  };
}

export async function logout(rawSessionToken, clientInfo = {}) {
  if (!rawSessionToken) return;
  const db = await getDb();
  const tokenHash = hashToken(rawSessionToken);

  const res = await db.query(`
    UPDATE sessions
    SET revoked_at = CURRENT_TIMESTAMP
    WHERE session_token_hash = $1
    RETURNING employee_id
  `, [tokenHash]);

  if (res.rows.length > 0) {
    const employeeId = res.rows[0].employee_id;
    await db.query(`
      INSERT INTO audit_logs (employee_id, action, ip_address, user_agent)
      VALUES ($1, 'LOGOUT', $2, $3)
    `, [employeeId, clientInfo.ip || null, clientInfo.userAgent || null]);
  }
}

export default { login, verifySession, logout, hashToken, AuthError };
