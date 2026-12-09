import express from 'express';
import { requireAdmin } from '../middlewares/authMiddleware.js';
import { getDb } from '../../db/index.js';
import { getLocalDateString, isWorkingDay } from '../utils/time.js';
import config from '../config.js';
import { classifyMonthlyDay, calculateDuration } from '../services/monthlyReport.js';

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

// Menentukan jenis hari: FUTURE (belum terjadi), OFF (non-kerja/libur), WORKDAY
function getDayType(dateStr) {
  if (dateStr > getLocalDateString(new Date())) return 'FUTURE';
  return isWorkingDay(dateStr) ? 'WORKDAY' : 'OFF';
}

const router = express.Router();

// Semua rute admin diproteksi middleware requireAdmin
router.use(requireAdmin);

/**
 * Bab 21: Ringkasan Metrik Dashboard Admin
 */
router.get('/dashboard', async (req, res) => {
  try {
    const db = await getDb();
    const dateStr = req.query.date || getLocalDateString(new Date());

    if (
      typeof dateStr !== 'string' ||
      !DATE_ONLY_RE.test(dateStr) ||
      Number.isNaN(new Date(`${dateStr}T00:00:00.000Z`).getTime()) ||
      new Date(`${dateStr}T00:00:00.000Z`).toISOString().slice(0, 10) !== dateStr
    ) {
      return res.status(400).json({
        success: false,
        message: 'Format tanggal tidak valid. Gunakan YYYY-MM-DD.'
      });
    }

    // Karyawan aktif = tabel utama. LEFT JOIN attendance agar yang belum absen
    // tetap terhitung, dan LEFT JOIN LATERAL izin yang sudah DISETUJUI.
    const statsRes = await db.query(
      `
      SELECT
        COUNT(*)::int AS total_employees,
        COUNT(a.check_in_time)::int AS present_count,
        COUNT(CASE WHEN a.check_in_time IS NOT NULL
                    AND a.check_in_status = 'ON_TIME' THEN 1 END)::int AS on_time_count,
        COUNT(CASE WHEN a.check_in_time IS NOT NULL
                    AND a.check_in_status = 'LATE' THEN 1 END)::int AS late_count,
        COUNT(a.check_out_time)::int AS completed_count,
        COUNT(CASE WHEN a.check_in_time IS NULL
                    AND lv.id IS NOT NULL THEN 1 END)::int AS leave_count
      FROM employees e
      LEFT JOIN attendance a
        ON a.employee_id = e.id
       AND a.attendance_date = $1::date
      LEFT JOIN LATERAL (
        SELECT l.id
        FROM leave_requests l
        WHERE l.employee_id = e.id
          AND l.status = 'APPROVED'
          AND $1::date BETWEEN l.start_date AND l.end_date
        LIMIT 1
      ) lv ON TRUE
      WHERE e.role = 'EMPLOYEE'
        AND e.status = 'ACTIVE'
      `,
      [dateStr]
    );

    const stats = statsRes.rows[0];
    const totalEmployees = Number(stats.total_employees) || 0;
    const presentCount = Number(stats.present_count) || 0;
    const leaveCount = Number(stats.leave_count) || 0;

    // "Belum absen" hanya bermakna pada HARI KERJA yang sudah/sedang berjalan.
    // Hari libur, hari non-kerja, dan tanggal mendatang -> 0.
    const dayType = getDayType(dateStr);
    const absentCount =
      dayType === 'WORKDAY'
        ? Math.max(0, totalEmployees - presentCount - leaveCount)
        : 0;

    return res.json({
      success: true,
      date: dateStr,
      dayType,
      metrics: {
        totalEmployees,
        presentCount,
        onTimeCount: Number(stats.on_time_count) || 0,
        lateCount: Number(stats.late_count) || 0,
        leaveCount,
        absentCount,
        completedCount: Number(stats.completed_count) || 0
      }
    });

  } catch (err) {
    console.error('Gagal memuat metrik dashboard:', err);
    return res.status(500).json({
      success: false,
      message: 'Gagal memuat metrik dashboard.'
    });
  }
});


/**
 * Bab 21 & 22: Tabel Absensi & Filter Dashboard
 *
 * Filter:
 * - startDate
 * - endDate
 * - departmentId
 * - status
 * - search
 *
 * PENTING:
 * Employees menjadi tabel utama.
 * Attendance menggunakan LEFT JOIN.
 *
 * Dengan demikian:
 *
 * 10 karyawan aktif
 *      ↓
 * tetap 10 baris
 *
 * yang sudah absen:
 *      check_in_time = jam masuk
 *
 * yang belum absen:
 *      check_in_time = null
 *
 * yang sudah checkout:
 *      check_out_time = jam checkout
 *
 * yang belum checkout:
 *      check_out_time = null
 */
// Rekap satu bulan untuk setiap pegawai aktif.
router.get('/attendance/monthly', async (req, res) => {
  try {
    const month = String(req.query.month || '');
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month.startsWith('0000')) {
      return res.status(400).json({ success: false, message: 'Bulan harus berformat YYYY-MM.' });
    }
    const departmentId = req.query.departmentId ? Number(req.query.departmentId) : null;
    if (departmentId !== null && (!Number.isInteger(departmentId) || departmentId < 1)) {
      return res.status(400).json({ success: false, message: 'Departemen tidak valid.' });
    }
    const search = String(req.query.search || '').trim().toLowerCase();
    const [year, monthNumber] = month.split('-').map(Number);
    const dayCount = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
    const start = `${month}-01`;
    const end = `${month}-${String(dayCount).padStart(2, '0')}`;
    const today = getLocalDateString();
    const db = await getDb();
    const employees = await db.query(`
      SELECT e.id, e.employee_number, e.name, d.name AS department_name
      FROM employees e LEFT JOIN departments d ON d.id = e.department_id
      WHERE e.role = 'EMPLOYEE' AND e.status = 'ACTIVE'
        AND ($1::int IS NULL OR e.department_id = $1)
        AND ($2::text = '' OR LOWER(e.name) LIKE $3 OR LOWER(e.employee_number) LIKE $3)
      ORDER BY e.name, e.id
    `, [departmentId, search, `%${search}%`]);
    const attendance = await db.query(`
      SELECT employee_id, to_char(attendance_date, 'YYYY-MM-DD') AS date, check_in_time, check_in_status, check_out_time
      FROM attendance WHERE attendance_date BETWEEN $1::date AND $2::date
    `, [start, end]);
    const leaves = await db.query(`
      SELECT employee_id, leave_type, to_char(start_date, 'YYYY-MM-DD') AS start_date,
        to_char(end_date, 'YYYY-MM-DD') AS end_date
      FROM leave_requests WHERE status = 'APPROVED'
        AND start_date <= $2::date AND end_date >= $1::date
      ORDER BY id
    `, [start, end]);
    const attendanceMap = new Map(attendance.rows.map(row => [`${row.employee_id}:${row.date}`, row]));
    const records = employees.rows.map(employee => {
      const totals = { present: 0, izin: 0, sakit: 0, cuti: 0, absent: 0 };
      const days = [];
      for (let day = 1; day <= dayCount; day++) {
        const date = `${month}-${String(day).padStart(2, '0')}`;
        const att = attendanceMap.get(`${employee.id}:${date}`);
        const leave = leaves.rows.find(item => item.employee_id === employee.id && item.start_date <= date && item.end_date >= date);
        const status = classifyMonthlyDay({ date, today, workingDay: isWorkingDay(date), attendance: att, leaveType: leave?.leave_type });
        if (status === 'PRESENT') totals.present++;
        else if (status === 'ABSENT') totals.absent++;
        else if (['IZIN', 'SAKIT', 'CUTI'].includes(status)) totals[status.toLowerCase()]++;
        days.push({ date, status, check_in_time: att?.check_in_time || null,
          check_out_time: att?.check_out_time || null, check_in_status: att?.check_in_status || null,
          duration: calculateDuration(att?.check_in_time, att?.check_out_time) });
      }
      return { ...employee, totals, days };
    });
    res.json({ success: true, month, dayCount, checkInLimit: config.checkInLimit, checkOutStart: config.checkOutStart, data: records });
  } catch (err) {
    console.error('Gagal memuat rekap bulanan:', err);
    res.status(500).json({ success: false, message: 'Gagal memuat rekap bulanan.' });
  }
});

router.get('/attendance', async (req, res) => {
  try {
    const db = await getDb();

    // =========================================================
    // VALIDASI TANGGAL
    // =========================================================
    const isValidDate = (value) => {
      if (
        typeof value !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(value)
      ) {
        return false;
      }

      const parsed = new Date(
        `${value}T00:00:00.000Z`
      );

      return (
        !Number.isNaN(parsed.getTime()) &&
        parsed.toISOString().slice(0, 10) === value
      );
    };

    // Tetap kompatibel dengan pemanggilan lama ?date=...
    const legacyDate =
      req.query.date ||
      getLocalDateString(new Date());

    const startDate =
      req.query.startDate || legacyDate;

    const endDate =
      req.query.endDate || legacyDate;

    if (
      !isValidDate(startDate) ||
      !isValidDate(endDate)
    ) {
      return res.status(400).json({
        success: false,
        message:
          'Format tanggal tidak valid. Gunakan YYYY-MM-DD.'
      });
    }

    if (startDate > endDate) {
      return res.status(400).json({
        success: false,
        message:
          'Tanggal awal tidak boleh melewati tanggal akhir.'
      });
    }

    // =========================================================
    // BATAS RENTANG MAKSIMAL 366 HARI
    // =========================================================
    const startTime = new Date(
      `${startDate}T00:00:00.000Z`
    ).getTime();

    const endTime = new Date(
      `${endDate}T00:00:00.000Z`
    ).getTime();

    const dayCount =
      Math.floor(
        (endTime - startTime) /
        (24 * 60 * 60 * 1000)
      ) + 1;

    if (dayCount > 366) {
      return res.status(400).json({
        success: false,
        message:
          'Rentang tanggal maksimal 366 hari.'
      });
    }

    // =========================================================
    // FILTER DEPARTEMEN
    // =========================================================
    const departmentIdRaw =
      req.query.departmentId;

    let departmentId = null;

    if (departmentIdRaw) {
      departmentId = Number(departmentIdRaw);

      if (
        !Number.isInteger(departmentId) ||
        departmentId <= 0
      ) {
        return res.status(400).json({
          success: false,
          message:
            'ID departemen tidak valid.'
        });
      }
    }

    // =========================================================
    // FILTER STATUS
    // =========================================================
    const statusFilter =
      req.query.status || null;

    const allowedStatuses = [
      'ON_TIME',
      'LATE',
      'COMPLETED',
      'ABSENT',
      'LEAVE'
    ];

    if (
      statusFilter &&
      !allowedStatuses.includes(statusFilter)
    ) {
      return res.status(400).json({
        success: false,
        message:
          'Filter status tidak valid.'
      });
    }

    // =========================================================
    // FILTER SEARCH
    // =========================================================
    const searchText = String(
      req.query.search || ''
    ).trim();

    const search = searchText
      ? `%${searchText.toLowerCase()}%`
      : null;

    // =========================================================
    // QUERY UTAMA
    // =========================================================
    //
    // STRUKTUR:
    //
    // employees
    //     ↓
    // CROSS JOIN tanggal
    //     ↓
    // LEFT JOIN attendance
    //
    // Hasil:
    //
    // 10 karyawan x 1 tanggal = 10 baris
    //
    // 10 karyawan x 3 tanggal = 30 baris
    //
    let query = `
      SELECT
        e.id AS employee_id,
        e.employee_number,
        e.name,
        e.position,
        e.status AS employee_status,

        d.id AS department_id,
        d.name AS department_name,
        d.code AS department_code,

        a.id AS attendance_id,

        TO_CHAR(
          calendar.attendance_date,
          'YYYY-MM-DD'
        ) AS attendance_date,

        a.check_in_time,
        a.check_in_status,

        a.check_out_time,
        a.check_out_status,

        lv.leave_type,
        lv.id AS leave_id

      FROM employees e

      CROSS JOIN generate_series(
        $1::date,
        $2::date,
        INTERVAL '1 day'
      ) AS calendar(attendance_date)

      LEFT JOIN departments d
        ON e.department_id = d.id

      LEFT JOIN attendance a
        ON a.employee_id = e.id
       AND a.attendance_date =
           calendar.attendance_date::date

      LEFT JOIN LATERAL (
        SELECT l.id, l.leave_type
        FROM leave_requests l
        WHERE l.employee_id = e.id
          AND l.status = 'APPROVED'
          AND calendar.attendance_date::date
              BETWEEN l.start_date AND l.end_date
        LIMIT 1
      ) lv ON TRUE

      -- Karyawan aktif selalu tampil. Karyawan NONAKTIF tetap tampil
      -- pada tanggal di mana ia punya data absensi (riwayat tidak hilang).
      WHERE e.role = 'EMPLOYEE'
        AND (e.status = 'ACTIVE' OR a.id IS NOT NULL)
    `;

    const params = [
      startDate,
      endDate
    ];

    let paramIndex = 3;

    // =========================================================
    // FILTER DEPARTEMEN
    // =========================================================
    if (departmentId !== null) {
      query += `
        AND e.department_id = $${paramIndex}
      `;

      params.push(departmentId);
      paramIndex++;
    }

    // =========================================================
    // FILTER SEARCH
    // =========================================================
    if (search) {
      query += `
        AND (
          LOWER(e.name) LIKE $${paramIndex}
          OR LOWER(e.employee_number) LIKE $${paramIndex}
        )
      `;

      params.push(search);
      paramIndex++;
    }

    // =========================================================
    // URUTAN DATA
    // =========================================================
    query += `
      ORDER BY
        calendar.attendance_date ASC,
        a.check_in_time ASC NULLS LAST,
        e.name ASC
    `;

    const result = await db.query(
      query,
      params
    );

    // ---------------------------------------------------------
    // TURUNKAN STATUS KEHADIRAN PER BARIS
    // ---------------------------------------------------------
    //  PRESENT : punya check-in
    //  LEAVE   : tanpa check-in, tetapi ada izin/sakit/cuti DISETUJUI
    //  ABSENT  : hari kerja (sudah/sedang berjalan), tanpa check-in & izin
    //  OFF     : bukan hari kerja / libur  -> baris disembunyikan
    //  FUTURE  : tanggal belum terjadi     -> baris disembunyikan
    const rows = [];

    for (const row of result.rows) {
      let state;

      if (row.check_in_time) {
        state = 'PRESENT';
      } else if (row.leave_type) {
        state = 'LEAVE';
      } else {
        const dayType = getDayType(row.attendance_date);
        if (dayType !== 'WORKDAY') continue;
        state = 'ABSENT';
      }

      if (statusFilter === 'ON_TIME' && !(state === 'PRESENT' && row.check_in_status === 'ON_TIME')) continue;
      if (statusFilter === 'LATE' && !(state === 'PRESENT' && row.check_in_status === 'LATE')) continue;
      if (statusFilter === 'COMPLETED' && !row.check_out_time) continue;
      if (statusFilter === 'ABSENT' && state !== 'ABSENT') continue;
      if (statusFilter === 'LEAVE' && state !== 'LEAVE') continue;

      rows.push({ ...row, attendance_state: state });
    }

    return res.json({
      success: true,
      count: rows.length,
      data: rows
    });

  } catch (err) {
    console.error(
      'Gagal memuat data absensi:',
      err
    );

    return res.status(500).json({
      success: false,
      message:
        'Gagal memuat data absensi.'
    });
  }
});


/**
 * Daftar Departemen untuk dropdown filter
 */
router.get('/departments', async (req, res) => {
  try {
    const db = await getDb();

    const result = await db.query(`
      SELECT *
      FROM departments
      ORDER BY name ASC
    `);

    return res.json({
      success: true,
      data: result.rows
    });

  } catch (err) {
    console.error(
      'Gagal memuat departemen:',
      err
    );

    return res.status(500).json({
      success: false,
      message:
        'Gagal memuat daftar departemen.'
    });
  }
});


/**
 * Log Audit Keamanan
 * Bab 23.5 & Bab 29
 */
router.get('/audit-logs', async (req, res) => {
  try {
    const db = await getDb();

    const query = `
      SELECT
        al.*,
        e.name AS employee_name,
        e.employee_number

      FROM audit_logs al

      LEFT JOIN employees e
        ON al.employee_id = e.id

      ORDER BY al.created_at DESC

      LIMIT 50
    `;

    const result = await db.query(query);

    return res.json({
      success: true,
      data: result.rows
    });

  } catch (err) {
    console.error(
      'Gagal memuat log audit:',
      err
    );

    return res.status(500).json({
      success: false,
      message:
        'Gagal memuat log audit.'
    });
  }
});


/**
 * Daftar ringkas karyawan aktif untuk dropdown "Input Absen Manual".
 * GET /api/admin/employee-options
 *
 * Dibuat terpisah dari /api/admin/employees (yang dibatasi 100 data per
 * halaman) supaya dropdown selalu memuat seluruh karyawan aktif.
 */
router.get('/employee-options', async (req, res) => {
  try {
    const db = await getDb();

    const result = await db.query(`
      SELECT
        e.id,
        e.employee_number,
        e.name,
        e.position,
        d.name AS department_name
      FROM employees e
      LEFT JOIN departments d ON e.department_id = d.id
      WHERE e.role = 'EMPLOYEE'
        AND e.status = 'ACTIVE'
      ORDER BY e.name ASC
    `);

    return res.json({
      success: true,
      data: result.rows
    });
  } catch (err) {
    console.error('Gagal memuat opsi karyawan:', err);
    return res.status(500).json({
      success: false,
      message: 'Gagal memuat daftar karyawan.'
    });
  }
});


/**
 * Tambah / Sesuaikan Absensi Manual Karyawan
 * POST /api/admin/attendance/manual
 *
 * Aturan:
 * - Jam masuk wajib diisi. Jam pulang opsional.
 * - Jika field jam dikirim kosong (null / ""), nilainya DIHAPUS (dipakai
 *   saat admin mengosongkan jam pulang). Jika field tidak dikirim sama
 *   sekali, nilai lama dipertahankan.
 * - Status "AUTO" / kosong dihitung dari jam (batas CHECK_IN_LIMIT).
 * - Status tidak pernah disimpan jika jam terkait kosong.
 * - Setiap perubahan dicatat di audit_logs beserta data sebelum & sesudah.
 */
const MANUAL_TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/;
const MANUAL_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// Mengembalikan 'HH:MM:SS', null (kosong) atau undefined (format salah).
function normalizeManualTime(value) {
  if (value === null || value === undefined) return null;
  const raw = String(value).trim();
  if (raw === '') return null;
  const m = raw.match(MANUAL_TIME_RE);
  if (!m) return undefined;
  return `${m[1]}:${m[2]}:${m[3] || '00'}`;
}

function isRealDate(value) {
  if (typeof value !== 'string' || !MANUAL_DATE_RE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

router.post('/attendance/manual', async (req, res) => {
  const fail = (status, message) =>
    res.status(status).json({ success: false, message });

  try {
    const body = req.body || {};
    const has = (key) => Object.prototype.hasOwnProperty.call(body, key);

    // ---------------------------------------------------------
    // VALIDASI INPUT
    // ---------------------------------------------------------
    const employeeId = Number(body.employee_id);
    if (!Number.isSafeInteger(employeeId) || employeeId <= 0) {
      return fail(400, 'Karyawan/Guru wajib dipilih.');
    }

    const attendanceDate = body.attendance_date;
    if (!isRealDate(attendanceDate)) {
      return fail(400, 'Tanggal absensi wajib diisi dengan format YYYY-MM-DD yang valid.');
    }

    // Tolak tanggal di masa depan (toleransi 1 hari untuk selisih zona waktu server)
    if (attendanceDate > getLocalDateString(new Date(Date.now() + 24 * 60 * 60 * 1000))) {
      return fail(400, 'Tanggal absensi tidak boleh di masa depan.');
    }

    const newIn = has('check_in_time') ? normalizeManualTime(body.check_in_time) : undefined;
    const newOut = has('check_out_time') ? normalizeManualTime(body.check_out_time) : undefined;

    if (has('check_in_time') && body.check_in_time && newIn === undefined) {
      return fail(400, 'Format jam masuk tidak valid. Gunakan HH:MM atau HH:MM:SS.');
    }
    if (has('check_out_time') && body.check_out_time && newOut === undefined) {
      return fail(400, 'Format jam pulang tidak valid. Gunakan HH:MM atau HH:MM:SS.');
    }

    const requestedInStatus = body.check_in_status;
    if (
      requestedInStatus &&
      !['AUTO', 'ON_TIME', 'LATE'].includes(requestedInStatus)
    ) {
      return fail(400, 'Status masuk tidak valid.');
    }

    const requestedOutStatus = body.check_out_status;
    if (
      requestedOutStatus &&
      !['AUTO', 'COMPLETED'].includes(requestedOutStatus)
    ) {
      return fail(400, 'Status pulang tidak valid.');
    }

    const reasonRaw = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (reasonRaw.length > 500) {
      return fail(400, 'Alasan/catatan maksimal 500 karakter.');
    }
    const finalReason = reasonRaw || 'Input manual oleh Admin';

    const db = await getDb();

    // ---------------------------------------------------------
    // CEK KARYAWAN
    // ---------------------------------------------------------
    const empRes = await db.query(
      `SELECT id, employee_number, name, role, status
       FROM employees WHERE id = $1`,
      [employeeId]
    );
    if (empRes.rows.length === 0) {
      return fail(404, 'Data karyawan tidak ditemukan.');
    }
    const employee = empRes.rows[0];
    if (employee.role !== 'EMPLOYEE') {
      return fail(400, 'Absensi manual hanya untuk akun karyawan/guru.');
    }
    if (employee.status !== 'ACTIVE') {
      return fail(400, 'Karyawan ini berstatus tidak aktif.');
    }

    // ---------------------------------------------------------
    // GABUNGKAN DENGAN DATA LAMA (JIKA ADA)
    // ---------------------------------------------------------
    const existing = await db.query(
      `SELECT * FROM attendance
       WHERE employee_id = $1 AND attendance_date = $2`,
      [employeeId, attendanceDate]
    );
    const prev = existing.rows[0] || null;

    const finalIn = newIn !== undefined ? newIn : (prev ? prev.check_in_time : null);
    const finalOut = newOut !== undefined ? newOut : (prev ? prev.check_out_time : null);

    if (!finalIn) {
      return fail(400, 'Jam masuk wajib diisi.');
    }
    if (finalOut && finalOut <= finalIn) {
      return fail(400, 'Jam pulang harus lebih akhir dari jam masuk.');
    }

    // Status masuk: manual (ON_TIME/LATE) atau otomatis dari jam
    const limitIn = normalizeManualTime(config.checkInLimit) || '07:00:00';
    let finalInStatus;
    if (requestedInStatus === 'ON_TIME' || requestedInStatus === 'LATE') {
      finalInStatus = requestedInStatus;
    } else {
      finalInStatus = finalIn <= limitIn ? 'ON_TIME' : 'LATE';
    }

    // Status pulang: hanya ada jika jam pulang ada
    const finalOutStatus = finalOut ? 'COMPLETED' : null;

    // ---------------------------------------------------------
    // SIMPAN
    // ---------------------------------------------------------
    let attendanceRecord;
    let operation;

    if (prev) {
      operation = 'UPDATE';
      const updateRes = await db.query(`
        UPDATE attendance
        SET check_in_time = $1,
            check_in_status = $2,
            check_out_time = $3,
            check_out_status = $4,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = $5
        RETURNING *
      `, [finalIn, finalInStatus, finalOut, finalOutStatus, prev.id]);
      attendanceRecord = updateRes.rows[0];
    } else {
      operation = 'CREATE';
      const insertRes = await db.query(`
        INSERT INTO attendance (
          employee_id, attendance_date,
          check_in_time, check_in_status,
          check_out_time, check_out_status
        )
        VALUES ($1, $2, $3, $4, $5, $6)
        RETURNING *
      `, [employeeId, attendanceDate, finalIn, finalInStatus, finalOut, finalOutStatus]);
      attendanceRecord = insertRes.rows[0];
    }

    // ---------------------------------------------------------
    // AUDIT LOG (data sebelum & sesudah)
    // ---------------------------------------------------------
    await db.query(`
      INSERT INTO audit_logs (employee_id, action, ip_address, user_agent, metadata)
      VALUES ($1, 'MANUAL_ATTENDANCE', $2, $3, $4)
    `, [
      req.user.id,
      req.ip || null,
      req.headers['user-agent'] || null,
      JSON.stringify({
        operation,
        target_employee_id: employee.id,
        employee_number: employee.employee_number,
        employee_name: employee.name,
        attendance_date: attendanceDate,
        previous: prev
          ? {
              check_in_time: prev.check_in_time,
              check_in_status: prev.check_in_status,
              check_out_time: prev.check_out_time,
              check_out_status: prev.check_out_status
            }
          : null,
        current: {
          check_in_time: finalIn,
          check_in_status: finalInStatus,
          check_out_time: finalOut,
          check_out_status: finalOutStatus
        },
        reason: finalReason
      })
    ]);

    return res.json({
      success: true,
      operation,
      message: `Absensi manual untuk ${employee.name} (${employee.employee_number}) tanggal ${attendanceDate} berhasil ${operation === 'CREATE' ? 'ditambahkan' : 'diperbarui'}.`,
      attendance: {
        ...attendanceRecord,
        attendance_date: attendanceDate
      }
    });

  } catch (err) {
    console.error('Gagal menyimpan absensi manual:', err);
    // Jangan bocorkan detail error internal / database ke klien
    return fail(500, 'Terjadi kesalahan pada server saat menyimpan absensi manual.');
  }
});

export default router;
