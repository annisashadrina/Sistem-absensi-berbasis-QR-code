import { getDb } from '../../db/index.js';
import config from '../config.js';
import { validateQrToken, markTokenAsUsed } from './qrService.js';

/**
 * Format Date object to YYYY-MM-DD
 */
export function getLocalDateString(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Format Date object to HH:mm:ss
 */
export function getLocalTimeString(date = new Date()) {
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  const seconds = String(date.getSeconds()).padStart(2, '0');
  return `${hours}:${minutes}:${seconds}`;
}

/**
 * Proses Absensi Masuk (Check-In)
 */
export async function processCheckIn(employeeId, qrToken, clientInfo = {}) {
  const db = await getDb();
  const serverNow = new Date();
  const todayStr = getLocalDateString(serverNow);
  const timeStr = getLocalTimeString(serverNow);

  // 1. Cek Karyawan
  const empRes = await db.query('SELECT * FROM employees WHERE id = $1', [employeeId]);
  if (empRes.rows.length === 0) {
    throw new Error('Data karyawan tidak ditemukan.');
  }
  const employee = empRes.rows[0];
  if (employee.status !== 'ACTIVE') {
    throw new Error('Status akun karyawan tidak aktif.');
  }

  // 2. Validasi Token QR
  const qrValidation = await validateQrToken(qrToken, 'CHECK_IN');
  if (!qrValidation.valid) {
    await db.query(`
      INSERT INTO audit_logs (employee_id, action, ip_address, user_agent, metadata)
      VALUES ($1, 'INVALID_QR', $2, $3, $4)
    `, [employeeId, clientInfo.ip || null, clientInfo.userAgent || null, JSON.stringify({ reason: qrValidation.reason, token: qrToken })]);

    throw new Error(qrValidation.reason);
  }

  // 3. Cek apakah karyawan sudah check-in hari ini
  const checkExisting = await db.query(`
    SELECT * FROM attendance 
    WHERE employee_id = $1 AND attendance_date = $2
  `, [employeeId, todayStr]);

  if (checkExisting.rows.length > 0) {
    await db.query(`
      INSERT INTO audit_logs (employee_id, action, ip_address, user_agent, metadata)
      VALUES ($1, 'DUPLICATE_ATTENDANCE', $2, $3, $4)
    `, [employeeId, clientInfo.ip || null, clientInfo.userAgent || null, JSON.stringify({ attempt: 'CHECK_IN' })]);

    throw new Error('Anda sudah melakukan absensi masuk hari ini.');
  }

  // 4. Tentukan status ketepatan waktu (Batas 08:00:00)
  const status = timeStr <= config.checkInLimit ? 'ON_TIME' : 'LATE';

  // 5. Simpan record absensi
  const insertQuery = `
    INSERT INTO attendance (employee_id, attendance_date, check_in_time, check_in_status)
    VALUES ($1, $2, $3, $4)
    RETURNING *
  `;
  const result = await db.query(insertQuery, [employeeId, todayStr, timeStr, status]);
  const attendance = result.rows[0];

  // 6. Tandai token QR sebagai USED (Single-Use Token)
  await markTokenAsUsed(qrValidation.tokenId);

  // 7. Catat audit log
  await db.query(`
    INSERT INTO audit_logs (employee_id, action, ip_address, user_agent, metadata)
    VALUES ($1, 'CHECK_IN', $2, $3, $4)
  `, [employeeId, clientInfo.ip || null, clientInfo.userAgent || null, JSON.stringify({ time: timeStr, status })]);

  const motivationMessage = status === 'ON_TIME'
    ? `Selamat bekerja, ${employee.name}! Absensi masuk berhasil dicatat pukul ${timeStr} (Tepat Waktu). Semangat beraktivitas dan berikan yang terbaik hari ini! 🌟💼`
    : `Absensi masuk berhasil dicatat pukul ${timeStr} (Terlambat). Tetap semangat bekerja dan berikan yang terbaik hari ini! 💪`;

  return {
    success: true,
    message: motivationMessage,
    attendance: {
      id: attendance.id,
      employee_id: employee.id,
      employee_name: employee.name,
      employee_number: employee.employee_number,
      attendance_date: todayStr,
      check_in_time: timeStr,
      status: status,
      is_late: status === 'LATE'
    }
  };
}

/**
 * Proses Absensi Pulang (Check-Out)
 */
export async function processCheckOut(employeeId, qrToken, clientInfo = {}) {
  const db = await getDb();
  const serverNow = new Date();
  const todayStr = getLocalDateString(serverNow);
  const timeStr = getLocalTimeString(serverNow);

  // 1. Cek Karyawan
  const empRes = await db.query('SELECT * FROM employees WHERE id = $1', [employeeId]);
  if (empRes.rows.length === 0) {
    throw new Error('Data karyawan tidak ditemukan.');
  }
  const employee = empRes.rows[0];
  if (employee.status !== 'ACTIVE') {
    throw new Error('Status akun karyawan tidak aktif.');
  }

  // 2. Cek jam server: Absen pulang baru tersedia mulai pukul 16:00:00
  if (timeStr < config.checkOutStart) {
    throw new Error(`Absensi pulang belum tersedia. Layanan absensi pulang baru dibuka mulai pukul ${config.checkOutStart.substring(0, 5)}.`);
  }

  // 3. Validasi Token QR
  const qrValidation = await validateQrToken(qrToken, 'CHECK_OUT');
  if (!qrValidation.valid) {
    await db.query(`
      INSERT INTO audit_logs (employee_id, action, ip_address, user_agent, metadata)
      VALUES ($1, 'INVALID_QR', $2, $3, $4)
    `, [employeeId, clientInfo.ip || null, clientInfo.userAgent || null, JSON.stringify({ reason: qrValidation.reason, token: qrToken })]);

    throw new Error(qrValidation.reason);
  }

  // 4. Cek apakah karyawan sudah check-in hari ini
  const checkExisting = await db.query(`
    SELECT * FROM attendance 
    WHERE employee_id = $1 AND attendance_date = $2
  `, [employeeId, todayStr]);

  if (checkExisting.rows.length === 0) {
    throw new Error('Anda belum melakukan absensi masuk hari ini. Absensi pulang ditolak.');
  }

  const existingAttendance = checkExisting.rows[0];

  // 5. Cek apakah karyawan sudah pernah check-out hari ini
  if (existingAttendance.check_out_time) {
    throw new Error('Anda sudah melakukan absensi pulang hari ini.');
  }

  // 6. Update attendance record
  const updateQuery = `
    UPDATE attendance
    SET check_out_time = $1, check_out_status = 'COMPLETED', updated_at = CURRENT_TIMESTAMP
    WHERE id = $2
    RETURNING *
  `;
  const result = await db.query(updateQuery, [timeStr, existingAttendance.id]);
  const attendance = result.rows[0];

  // 7. Tandai token QR sebagai USED
  await markTokenAsUsed(qrValidation.tokenId);

  // 8. Catat audit log
  await db.query(`
    INSERT INTO audit_logs (employee_id, action, ip_address, user_agent, metadata)
    VALUES ($1, 'CHECK_OUT', $2, $3, $4)
  `, [employeeId, clientInfo.ip || null, clientInfo.userAgent || null, JSON.stringify({ time: timeStr, status: 'COMPLETED' })]);

  return {
    success: true,
    message: `Absensi pulang berhasil dicatat pada pukul ${timeStr}. Terima kasih banyak atas dedikasi dan kerja keras Anda hari ini! Selamat beristirahat dan hati-hati di jalan. 🏡✨`,
    attendance: {
      id: attendance.id,
      employee_id: employee.id,
      employee_name: employee.name,
      employee_number: employee.employee_number,
      attendance_date: todayStr,
      check_in_time: attendance.check_in_time,
      check_in_status: attendance.check_in_status,
      check_out_time: timeStr,
      status: 'COMPLETED'
    }
  };
}

/**
 * Proses Absensi Terpadu (Unified Scan)
 * Menghilangkan kebutuhan memilih manual tombol Absen Masuk vs Absen Pulang.
 * Sistem secara otomatis menentukan aksi berdasarkan jam dan riwayat absensi hari ini.
 */
export async function processUnifiedScan(employeeId, qrToken, clientInfo = {}) {
  const db = await getDb();
  const serverNow = new Date();
  const todayStr = getLocalDateString(serverNow);
  const timeStr = getLocalTimeString(serverNow);

  // 1. Cek Karyawan
  const empRes = await db.query('SELECT * FROM employees WHERE id = $1', [employeeId]);
  if (empRes.rows.length === 0) {
    throw new Error('Data karyawan tidak ditemukan.');
  }
  const employee = empRes.rows[0];
  if (employee.status !== 'ACTIVE') {
    throw new Error('Status akun karyawan tidak aktif.');
  }

  // 2. Cek apakah karyawan sudah memiliki data kehadiran hari ini
  const checkExisting = await db.query(`
    SELECT * FROM attendance 
    WHERE employee_id = $1 AND attendance_date = $2
  `, [employeeId, todayStr]);

  const existingAttendance = checkExisting.rows[0];

  // Skenario 1: Karyawan sudah check-in dan sudah check-out hari ini
  if (existingAttendance && existingAttendance.check_out_time) {
    return {
      success: true,
      already_completed: true,
      message: `Halo ${employee.name}, Anda sudah menyelesaikan seluruh absensi hari ini (Masuk: ${existingAttendance.check_in_time}, Pulang: ${existingAttendance.check_out_time}). Terima kasih dan sampai jumpa besok! 🌟`,
      attendance: existingAttendance
    };
  }

  // Skenario 2: Karyawan sudah check-in, tetapi belum check-out
  if (existingAttendance && existingAttendance.check_in_time) {
    // Jika belum masuk jam pulang (< 16:00:00)
    if (timeStr < config.checkOutStart) {
      return {
        success: true,
        already_checked_in: true,
        message: `Halo ${employee.name}, Anda sudah berhasil absen masuk hari ini pukul ${existingAttendance.check_in_time} (${existingAttendance.check_in_status === 'ON_TIME' ? 'Tepat Waktu' : 'Terlambat'}). Absensi pulang baru dibuka mulai pukul ${config.checkOutStart.substring(0, 5)}. Semangat bekerja! 💪`,
        attendance: existingAttendance
      };
    }

    // Jika sudah memasuki jam pulang (>= 16:00:00), otomatis proses Absensi Pulang
    return await processCheckOut(employeeId, qrToken, clientInfo);
  }

  // Skenario 3: Karyawan belum check-in hari ini
  // Jika sudah memasuki jam pulang (>= 16:00:00), tolak karena absensi datang tidak tercatat
  if (timeStr >= config.checkOutStart) {
    throw new Error('Anda belum melakukan absensi masuk hari ini. Karena sesi kedatangan telah berakhir, silakan hubungi Admin untuk pencatatan absensi manual.');
  }

  // Jika masih dalam sesi kedatangan, otomatis proses Absensi Masuk
  return await processCheckIn(employeeId, qrToken, clientInfo);
}

/**
 * Mendapatkan 5 Karyawan Terawal Hari Ini (Bab 19)
 */
export async function getTop5Early(dateStr = null) {
  const db = await getDb();
  const targetDate = dateStr || getLocalDateString(new Date());

  const query = `
    SELECT a.id, a.check_in_time, a.check_in_status,
           e.id as employee_id, e.name, e.employee_number, e.position,
           d.name as department_name, d.code as department_code
    FROM attendance a
    JOIN employees e ON a.employee_id = e.id
    LEFT JOIN departments d ON e.department_id = d.id
    WHERE a.attendance_date = $1 AND a.check_in_time IS NOT NULL
    ORDER BY a.check_in_time ASC
    LIMIT 5
  `;
  const result = await db.query(query, [targetDate]);
  return result.rows;
}

/**
 * Mendapatkan Live Feed Status Absensi Hari Ini untuk Layar Display
 */
export async function getTodayLiveFeed(dateStr = null, limit = 15) {
  const db = await getDb();
  const targetDate = dateStr || getLocalDateString(new Date());

  const query = `
    SELECT a.id, a.check_in_time, a.check_in_status, a.check_out_time, a.check_out_status,
           e.name, e.employee_number, e.position,
           d.name as department_name, d.code as department_code
    FROM attendance a
    JOIN employees e ON a.employee_id = e.id
    LEFT JOIN departments d ON e.department_id = d.id
    WHERE a.attendance_date = $1
    ORDER BY COALESCE(a.check_out_time, a.check_in_time) DESC
    LIMIT $2
  `;
  const result = await db.query(query, [targetDate, limit]);
  return result.rows;
}

/**
 * Mendapatkan Status Kehadiran Karyawan Tertentu Hari Ini
 */
export async function getEmployeeTodayStatus(employeeId) {
  const db = await getDb();
  const todayStr = getLocalDateString(new Date());

  const query = `
    SELECT * FROM attendance
    WHERE employee_id = $1 AND attendance_date = $2
  `;
  const result = await db.query(query, [employeeId, todayStr]);
  return result.rows[0] || null;
}

export default {
  getLocalDateString,
  getLocalTimeString,
  processCheckIn,
  processCheckOut,
  processUnifiedScan,
  getTop5Early,
  getTodayLiveFeed,
  getEmployeeTodayStatus
};
