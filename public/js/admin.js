/**
 * SCRIPT DASHBOARD ADMIN HR
 */

let currentAttendanceData = [];

// Di HP baris tampil sebagai kartu yang tinggi, jadi halamannya dibuat lebih pendek
const ATTENDANCE_PAGE_SIZE =
  window.matchMedia('(max-width: 768px)').matches ? 20 : 50;
let attendancePage = 1;

const LEAVE_TYPE_LABELS = {
  SAKIT: 'Sakit',
  IZIN: 'Izin',
  CUTI: 'Cuti'
};

function leaveLabel(type) {
  return LEAVE_TYPE_LABELS[type] || 'Izin';
}

function isInactiveRow(item) {
  return Boolean(item.employee_status) && item.employee_status !== 'ACTIVE';
}

function isLeaveRow(item) {
  return item.attendance_state === 'LEAVE' && !item.check_in_time;
}

// =========================================================
// DOM ELEMENTS
// =========================================================

const adminName = document.getElementById('adminName');

const filterStartDate = document.getElementById('filterStartDate');
const filterEndDate = document.getElementById('filterEndDate');
const filterDepartment = document.getElementById('filterDepartment');
const filterStatus = document.getElementById('filterStatus');
const filterSearch = document.getElementById('filterSearch');

const attendanceTableBody =
  document.getElementById('attendanceTableBody');

const auditTableBody =
  document.getElementById('auditTableBody');

const tableRecordCount =
  document.getElementById('tableRecordCount');

// =========================================================
// STAT ELEMENTS
// =========================================================

const metricTotal = document.getElementById('metricTotal');
const metricPresent = document.getElementById('metricPresent');
const metricOnTime = document.getElementById('metricOnTime');
const metricLate = document.getElementById('metricLate');
const metricAbsent = document.getElementById('metricAbsent');
const metricCompleted = document.getElementById('metricCompleted');
const metricLeave = document.getElementById('metricLeave');
const metricAbsentSub = document.getElementById('metricAbsentSub');
const dayTypeNote = document.getElementById('dayTypeNote');


// =========================================================
// HELPER FORMAT TANGGAL & WAKTU
// =========================================================

/**
 * Mengubah timestamp database menjadi HH:MM.
 *
 * Contoh:
 * 2026-10-23T08:12:34.000Z
 * menjadi
 * 15:12
 *
 * Jika backend sudah mengirim HH:MM:SS,
 * fungsi ini juga tetap aman.
 */
function formatAttendanceTime(value) {
  if (!value) return '-';

  const text = String(value);

  // Jika sudah berupa HH:MM atau HH:MM:SS
  if (/^\d{2}:\d{2}(:\d{2})?$/.test(text)) {
    return text.slice(0, 5);
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return text;
  }

  return date.toLocaleTimeString('id-ID', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
}


/**
 * Format tanggal agar tetap YYYY-MM-DD.
 */
function formatAttendanceDate(value) {
  if (!value) return '-';

  const text = String(value);

  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    return text;
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return text;
  }

  return date.toLocaleDateString('en-CA', {
    timeZone: 'Asia/Jakarta'
  });
}


// =========================================================
// 1. INISIALISASI & VERIFIKASI HAK AKSES ADMIN
// =========================================================

async function checkAdminAuth() {
  try {
    const res = await fetch('/api/auth/me');
    const data = await res.json();

    if (
      !data.success ||
      !data.user ||
      data.user.role !== 'ADMIN'
    ) {
      if (data.success && data.user && data.user.role !== 'ADMIN') {
        window.location.href = '/scan';
        return;
      }
      window.location.href = '/login?redirect=/admin';
      return;
    }

    if (adminName) {
      adminName.textContent = data.user.name;
    }

    initDashboard();

  } catch (err) {
    console.error('Gagal memverifikasi admin:', err);
    window.location.href = '/login?redirect=/admin';
  }
}


// =========================================================
// 2. SETUP AWAL TANGGAL & DROPDOWN
// =========================================================

async function initDashboard() {

  // Gunakan tanggal Indonesia agar tidak bergeser karena UTC.
  const today = new Date().toLocaleDateString('en-CA', {
    timeZone: 'Asia/Jakarta'
  });

  // Default:
  // tanggal 1 bulan berjalan sampai hari ini.
  const firstDay = `${today.slice(0, 7)}-01`;

  if (filterStartDate) {
    filterStartDate.value = firstDay;
  }

  if (filterEndDate) {
    filterEndDate.value = today;
  }

  await loadDepartments();
  await loadEmployeeDepartments();
  await loadDashboardMetrics();
  await loadAttendanceTable();
  document.getElementById('monthlyMonth').value = today.slice(0, 7);
  await loadMonthlyReport();
}


// =========================================================
// 3. LOAD DEPARTMENTS
// =========================================================

async function loadDepartments() {
  try {
    const res = await fetch('/api/admin/departments');
    const data = await res.json();

    if (data.success && filterDepartment) {

      data.data.forEach(d => {
        const opt = document.createElement('option');

        opt.value = d.id;
        opt.textContent = `${d.name} (${d.code})`;

        filterDepartment.appendChild(opt);
      });
    }

  } catch (err) {
    console.error('Error loading departments:', err);
  }
}


async function loadEmployeeDepartments() {
  const select =
    document.getElementById('employeeDepartment');

  if (!select) {
    console.warn(
      'Dropdown departemen karyawan tidak ditemukan.'
    );
    return;
  }

  try {
    const res =
      await fetch('/api/admin/departments');

    const result =
      await res.json();

    if (!res.ok || !result.success) {
      throw new Error(
        result.message ||
        'Gagal memuat departemen karyawan.'
      );
    }

    const currentValue = select.value;

    select.innerHTML =
      '<option value="">Semua Departemen</option>';

    const departments =
      Array.isArray(result.data)
        ? result.data
        : [];

    departments.forEach(department => {

      const option =
        document.createElement('option');

      option.value = department.id;

      option.textContent =
        `${department.name} (${department.code})`;

      select.appendChild(option);
    });

    if (
      currentValue &&
      [...select.options]
        .some(
          option =>
            option.value === currentValue
        )
    ) {
      select.value = currentValue;
    }

  } catch (err) {
    console.error(
      'Gagal memuat departemen karyawan:',
      err
    );
  }
}


// =========================================================
// 4. LOAD METRIK DASHBOARD
// =========================================================

async function loadDashboardMetrics() {

  const date =
    filterEndDate?.value;

  if (!date) return;

  try {

    const res =
      await fetch(
        `/api/admin/dashboard?date=${encodeURIComponent(date)}`
      );

    const data =
      await res.json();

    if (!res.ok || !data.success) {
      throw new Error(
        data.message ||
        'Gagal memuat metrik.'
      );
    }

    const m =
      data.metrics || {};

    /*
     * LOGIC REKAP:
     *
     * Total       = seluruh karyawan ACTIVE
     * Hadir       = karyawan yang punya check-in
     * Tepat waktu = check-in ON_TIME
     * Terlambat    = check-in LATE
     * Tidak hadir = Total - Hadir
     * Selesai     = sudah check-out
     */

    const totalEmployees =
      Number(m.totalEmployees) || 0;

    const presentCount =
      Number(m.presentCount) || 0;

    const onTimeCount =
      Number(m.onTimeCount) || 0;

    const lateCount =
      Number(m.lateCount) || 0;

    const completedCount =
      Number(m.completedCount) || 0;

    const leaveCount =
      Number(m.leaveCount) || 0;

    // Dihitung server: hanya hari kerja, dikurangi yang izin/sakit/cuti
    const absentCount =
      Number(m.absentCount) || 0;

    if (metricLeave) {
      metricLeave.textContent =
        leaveCount;
    }

    // Penjelasan jika tanggal akhir bukan hari kerja / belum terjadi
    const dayType = data.dayType || 'WORKDAY';

    if (dayTypeNote) {
      if (dayType === 'OFF') {
        dayTypeNote.textContent =
          'Tanggal akhir yang dipilih bukan hari kerja (libur / akhir pekan), sehingga tidak ada karyawan yang dihitung belum absen.';
        dayTypeNote.style.display = 'block';
      } else if (dayType === 'FUTURE') {
        dayTypeNote.textContent =
          'Tanggal akhir yang dipilih belum terjadi, sehingga belum ada data kehadiran.';
        dayTypeNote.style.display = 'block';
      } else {
        dayTypeNote.style.display = 'none';
      }
    }

    if (metricAbsentSub) {
      metricAbsentSub.textContent =
        dayType === 'WORKDAY'
          ? 'Belum ada record'
          : 'Bukan hari kerja';
    }

    if (metricTotal) {
      metricTotal.textContent =
        totalEmployees;
    }

    if (metricPresent) {
      metricPresent.textContent =
        presentCount;
    }

    if (metricOnTime) {
      metricOnTime.textContent =
        onTimeCount;
    }

    if (metricLate) {
      metricLate.textContent =
        lateCount;
    }

    if (metricAbsent) {
      metricAbsent.textContent =
        absentCount;
    }

    if (metricCompleted) {
      metricCompleted.textContent =
        completedCount;
    }

  } catch (err) {

    console.error(
      'Error loading metrics:',
      err
    );

    if (metricTotal) metricTotal.textContent = '-';
    if (metricPresent) metricPresent.textContent = '-';
    if (metricOnTime) metricOnTime.textContent = '-';
    if (metricLate) metricLate.textContent = '-';
    if (metricAbsent) metricAbsent.textContent = '-';
    if (metricCompleted) metricCompleted.textContent = '-';
    if (metricLeave) metricLeave.textContent = '-';
  }
}


// =========================================================
// 5. LOAD DATA TABEL ABSENSI
// =========================================================

async function loadAttendanceTable() {

  const startDate =
    filterStartDate?.value;

  const endDate =
    filterEndDate?.value;

  const dept =
    filterDepartment?.value;

  const status =
    filterStatus?.value;

  const search =
    filterSearch?.value.trim();

  // ---------------------------------------------------------
  // VALIDASI TANGGAL
  // ---------------------------------------------------------

  if (!startDate || !endDate) {

    alert(
      'Silakan pilih tanggal awal dan tanggal akhir.'
    );

    attendanceTableBody.innerHTML = `
      <tr>
        <td colspan="10"
            style="text-align:center;
                   padding:24px;
                   color:#b91c1c;">
          Tanggal awal dan tanggal akhir wajib diisi.
        </td>
      </tr>
    `;

    return;
  }


  if (startDate > endDate) {

    alert(
      'Tanggal awal tidak boleh melewati tanggal akhir.'
    );

    attendanceTableBody.innerHTML = `
      <tr>
        <td colspan="10"
            style="text-align:center;
                   padding:24px;
                   color:#b91c1c;">
          Periksa kembali rentang tanggal yang dipilih.
        </td>
      </tr>
    `;

    return;
  }


  // ---------------------------------------------------------
  // QUERY PARAMETER
  // ---------------------------------------------------------

  const params =
    new URLSearchParams({
      startDate,
      endDate
    });

  if (dept) {
    params.set(
      'departmentId',
      dept
    );
  }

  if (status) {
    params.set(
      'status',
      status
    );
  }

  if (search) {
    params.set(
      'search',
      search
    );
  }


  // ---------------------------------------------------------
  // LOADING STATE
  // ---------------------------------------------------------

  attendanceTableBody.innerHTML = `
    <tr>
      <td colspan="10"
          style="text-align:center;
                 color:#94a3b8;
                 padding:24px;">
        Memuat data absensi...
      </td>
    </tr>
  `;


  try {

    const res =
      await fetch(
        `/api/admin/attendance?${params.toString()}`
      );

    const data =
      await res.json();

    if (!res.ok || !data.success) {
      throw new Error(
        data.message ||
        'Gagal memuat data absensi.'
      );
    }

    currentAttendanceData =
      Array.isArray(data.data)
        ? data.data
        : [];


    // ---------------------------------------------------------
    // JUMLAH RECORD TABEL
    // ---------------------------------------------------------

    if (tableRecordCount) {

      tableRecordCount.textContent =
        `${currentAttendanceData.length} Catatan Absensi`;
    }


    renderAttendanceTable(
      currentAttendanceData
    );

  } catch (err) {

    console.error(
      'Error loading attendance:',
      err
    );

    currentAttendanceData = [];

    if (tableRecordCount) {
      tableRecordCount.textContent =
        '0 Catatan Absensi';
    }

    attendanceTableBody.innerHTML = `
      <tr>
        <td colspan="10"
            style="text-align:center;
                   color:#ef4444;
                   padding:24px;">
          Gagal memuat data:
          ${escapeHtml(err.message)}
        </td>
      </tr>
    `;
  }
}


// =========================================================
// 6. RENDER TABEL ABSENSI
// =========================================================

function renderAttendanceTable(list) {

  if (!list.length) {

    attendanceTableBody.innerHTML = `
      <tr>
        <td colspan="10"
            style="text-align:center;
                   color:#94a3b8;
                   padding:28px;">
          Tidak ada data kehadiran
          yang sesuai dengan filter.
        </td>
      </tr>
    `;

    updateAttendancePagination(0, 1);

    return;
  }


  // Paginasi sisi klien: hanya ATTENDANCE_PAGE_SIZE baris dirender sekaligus.
  // Ekspor CSV/Excel/PDF tetap memakai seluruh data (currentAttendanceData).
  const totalPages =
    Math.max(1, Math.ceil(list.length / ATTENDANCE_PAGE_SIZE));

  attendancePage =
    Math.min(Math.max(1, attendancePage), totalPages);

  const pageStart =
    (attendancePage - 1) * ATTENDANCE_PAGE_SIZE;

  const pageItems =
    list.slice(pageStart, pageStart + ATTENDANCE_PAGE_SIZE);

  updateAttendancePagination(list.length, totalPages);

  attendanceTableBody.innerHTML =
    pageItems.map((item, pageOffset) => {

      // Indeks ke currentAttendanceData (dipakai tombol Edit/Input)
      const rowIndex = pageStart + pageOffset;

      // -------------------------------------------------------
      // STATUS CHECK-IN
      // -------------------------------------------------------

      const hasCheckedIn =
        Boolean(item.check_in_time);

      const hasCheckedOut =
        Boolean(item.check_out_time);


      let statusBadge =
        '<span class="badge badge-absent">' +
        'BELUM ABSEN' +
        '</span>';


      const isLeave = isLeaveRow(item);

      if (isLeave) {
        statusBadge =
          '<span class="badge" ' +
          'style="background:#e0f2fe;color:#0369a1;">' +
          escapeHtml(leaveLabel(item.leave_type).toUpperCase()) +
          '</span>';
      }

      if (hasCheckedIn) {

        if (
          item.check_in_status ===
          'ON_TIME'
        ) {

          statusBadge =
            '<span class="badge badge-on-time">' +
            '✓ Tepat Waktu' +
            '</span>';

        } else if (
          item.check_in_status ===
          'LATE'
        ) {

          statusBadge =
            '<span class="badge badge-late">' +
            '⚠ Terlambat' +
            '</span>';

        } else {

          statusBadge =
            '<span class="badge badge-late">' +
            '⚠ ' +
            escapeHtml(
              String(
                item.check_in_status ||
                'Status tidak diketahui'
              )
            ) +
            '</span>';
        }
      }


      // -------------------------------------------------------
      // STATUS AKHIR / CHECK-OUT
      // -------------------------------------------------------

      let finalStatus =
        '<span class="badge" ' +
        'style="background:#f1f5f9;color:#64748b;">' +
        'BELUM ABSEN' +
        '</span>';


      if (hasCheckedOut) {

        finalStatus =
          '<span class="badge badge-completed">' +
          '✓ SELESAI' +
          '</span>';

      } else if (hasCheckedIn) {

        finalStatus =
          '<span class="badge" ' +
          'style="background:#fef3c7;color:#b45309;">' +
          'BELUM CHECK-OUT' +
          '</span>';
      }


      if (isLeave) {
        finalStatus =
          '<span class="badge" ' +
          'style="background:#e0f2fe;color:#0369a1;">' +
          'DISETUJUI' +
          '</span>';
      }


      // -------------------------------------------------------
      // FORMAT JAM
      // -------------------------------------------------------

      const checkInDisplay =
        hasCheckedIn
          ? formatAttendanceTime(
              item.check_in_time
            )
          : '-';


      const checkOutDisplay =
        hasCheckedOut
          ? formatAttendanceTime(
              item.check_out_time
            )
          : '-';


      // -------------------------------------------------------
      // RETURN ROW
      // -------------------------------------------------------

      return `
        <tr>

          <!-- NIK -->
          <td class="font-mono"
              style="font-weight:700;color:#0a3d24;">
            ${escapeHtml(
              String(
                item.employee_number ?? '-'
              )
            )}
          </td>

          <!-- TANGGAL -->
          <td class="font-mono">
            ${escapeHtml(
              formatAttendanceDate(
                item.attendance_date
              )
            )}
          </td>

          <!-- NAMA -->
          <td style="font-weight:600;">
            ${escapeHtml(
              String(
                item.name ?? '-'
              )
            )}${isInactiveRow(item)
              ? ' <span class="badge" style="background:#f1f5f9;color:#64748b;font-size:0.65rem;">Nonaktif</span>'
              : ''}
          </td>

          <!-- DEPARTEMEN -->
          <td>
            ${escapeHtml(
              String(
                item.department_name ?? '-'
              )
            )}
          </td>

          <!-- JABATAN -->
          <td style="color:#64748b;">
            ${escapeHtml(
              String(
                item.position ?? '-'
              )
            )}
          </td>

          <!-- CHECK-IN -->
          <td class="font-mono"
              style="font-weight:600;">
            ${escapeHtml(
              checkInDisplay
            )}
          </td>

          <!-- STATUS MASUK -->
          <td>
            ${statusBadge}
          </td>

          <!-- CHECK-OUT -->
          <td class="font-mono"
              style="font-weight:600;">
            ${escapeHtml(
              checkOutDisplay
            )}
          </td>

          <!-- STATUS AKHIR -->
          <td>
            ${finalStatus}
          </td>

          <!-- AKSI -->
          <td style="text-align: center;">
            ${isInactiveRow(item)
              ? '<span style="color:#94a3b8;">-</span>'
              : `<button type="button"
                    class="btn btn-sm btn-outline js-manual-edit"
                    style="padding: 4px 8px; font-size: 0.72rem; border-color: #0a3d24; color: #0a3d24; font-weight: 600;"
                    data-row-index="${rowIndex}"
                    title="${hasCheckedIn ? 'Edit absensi karyawan ini' : 'Input absensi manual karyawan ini'}">
              ${hasCheckedIn ? 'Edit' : 'Input'}
            </button>`}
          </td>

        </tr>
      `;

    }).join('');
}


// =========================================================
// 7. APPLY FILTER
// =========================================================

function updateAttendancePagination(totalRows, totalPages) {
  const bar = document.getElementById('attendancePagination');
  if (!bar) return;

  bar.style.display = totalRows > ATTENDANCE_PAGE_SIZE ? 'flex' : 'none';

  const info = document.getElementById('attendancePageInfo');
  if (info) {
    info.textContent =
      `Halaman ${attendancePage} dari ${totalPages} (${totalRows} baris)`;
  }

  const prev = document.getElementById('attendancePrevPage');
  const next = document.getElementById('attendanceNextPage');
  if (prev) prev.disabled = attendancePage <= 1;
  if (next) next.disabled = attendancePage >= totalPages;
}

function changeAttendancePage(delta) {
  attendancePage += delta;
  renderAttendanceTable(currentAttendanceData);
}

function applyFilters() {
  attendancePage = 1;
  loadDashboardMetrics();
  loadAttendanceTable();
}


// =========================================================
// 8. LOAD LOG AUDIT
// =========================================================

async function loadAuditLogs() {

  auditTableBody.innerHTML = `
    <tr>
      <td colspan="6"
          style="text-align:center;
                 color:#94a3b8;
                 padding:24px;">
        Memuat catatan audit...
      </td>
    </tr>
  `;

  try {

    const res =
      await fetch(
        '/api/admin/audit-logs'
      );

    const data =
      await res.json();

    if (data.success) {
      renderAuditTable(
        data.data
      );
    }

  } catch (err) {

    auditTableBody.innerHTML = `
      <tr>
        <td colspan="6"
            style="text-align:center;
                   color:#ef4444;
                   padding:24px;">
          Gagal memuat log audit:
          ${escapeHtml(err.message)}
        </td>
      </tr>
    `;
  }
}


function renderAuditTable(logs) {

  if (!logs.length) {

    auditTableBody.innerHTML = `
      <tr>
        <td colspan="6"
            style="text-align:center;
                   color:#94a3b8;
                   padding:28px;">
          Belum ada catatan aktivitas tercatat.
        </td>
      </tr>
    `;

    return;
  }


  auditTableBody.innerHTML =
    logs.map(log => {

      let actionBadge =
        `<span class="badge"
               style="background:#e2e8f0;color:#334155;">
          ${escapeHtml(log.action)}
        </span>`;


      if (log.action === 'CHECK_IN') {
        actionBadge =
          '<span class="badge badge-on-time">' +
          'CHECK_IN' +
          '</span>';
      }


      if (log.action === 'CHECK_OUT') {
        actionBadge =
          '<span class="badge badge-completed">' +
          'CHECK_OUT' +
          '</span>';
      }


      if (
        log.action === 'INVALID_QR' ||
        log.action === 'EXPIRED_QR'
      ) {
        actionBadge =
          '<span class="badge badge-absent">' +
          '⚠️ ' +
          escapeHtml(log.action) +
          '</span>';
      }


      if (
        log.action ===
        'DUPLICATE_ATTENDANCE'
      ) {
        actionBadge =
          '<span class="badge badge-late">' +
          '🚫 DUPLICATE' +
          '</span>';
      }


      const timeFormatted =
        new Date(
          log.created_at
        ).toLocaleString(
          'id-ID',
          {
            timeZone: 'Asia/Jakarta'
          }
        );


      const empInfo =
        log.employee_name
          ? `${log.employee_name} (${log.employee_number})`
          : '-';


      const metadataStr =
        typeof log.metadata === 'object'
          ? JSON.stringify(
              log.metadata
            )
          : (
              log.metadata ||
              '-'
            );


      return `
        <tr>

          <td class="font-mono"
              style="font-size:0.8rem;color:#64748b;">
            ${escapeHtml(
              timeFormatted
            )}
          </td>

          <td>
            ${actionBadge}
          </td>

          <td style="font-weight:600;">
            ${escapeHtml(
              empInfo
            )}
          </td>

          <td class="font-mono"
              style="font-size:0.8rem;">
            ${escapeHtml(
              log.ip_address || '-'
            )}
          </td>

          <td style="
              font-size:0.78rem;
              color:#64748b;
              max-width:200px;
              overflow:hidden;
              text-overflow:ellipsis;
              white-space:nowrap;">
            ${escapeHtml(
              log.user_agent || '-'
            )}
          </td>

          <td class="font-mono"
              style="
                font-size:0.75rem;
                color:#475569;">
            ${escapeHtml(
              metadataStr
            )}
          </td>

        </tr>
      `;

    }).join('');
}


// =========================================================
// 9. MANAJEMEN KARYAWAN
// =========================================================

let employeePage = 1;
let employeeTotalPages = 1;


async function loadEmployees() {

  const tbody =
    document.getElementById(
      'employeeTableBody'
    );

  if (!tbody) return;


  tbody.innerHTML = `
    <tr>
      <td colspan="7"
          style="text-align:center;padding:24px">
        Memuat data karyawan...
      </td>
    </tr>
  `;


  const selectedStatus =
    document.getElementById(
      'employeeStatus'
    )?.value || 'ACTIVE';


  const params =
    new URLSearchParams({
      page: String(employeePage),
      limit: '10',
      search:
        document.getElementById(
          'employeeSearch'
        )?.value.trim() || ''
    });


  const departmentId =
    document.getElementById(
      'employeeDepartment'
    )?.value || '';


  params.set(
    'status',
    selectedStatus
  );


  if (departmentId) {
    params.set(
      'departmentId',
      departmentId
    );
  }


  try {

    const res =
      await fetch(
        `/api/admin/employees?${params}`
      );

    const result =
      await res.json();


    if (!res.ok || !result.success) {
      throw new Error(
        result.message ||
        'Gagal mengambil data karyawan.'
      );
    }


    const employees =
      Array.isArray(result.data)
        ? result.data
        : [];


    const pagination =
      result.pagination || {};


    employeeTotalPages =
      Math.max(
        1,
        Number(
          pagination.totalPages
        ) || 1
      );


    const count =
      document.getElementById(
        'employeeRecordCount'
      );


    if (count) {
      count.textContent =
        `${pagination.total ?? employees.length} Karyawan`;
    }


    const pageInfo =
      document.getElementById(
        'employeePageInfo'
      );


    if (pageInfo) {
      pageInfo.textContent =
        `Halaman ${employeePage} dari ${employeeTotalPages}`;
    }


    const prev =
      document.getElementById(
        'employeePrevPage'
      );


    const next =
      document.getElementById(
        'employeeNextPage'
      );


    if (prev) {
      prev.disabled =
        employeePage <= 1;
    }


    if (next) {
      next.disabled =
        employeePage >= employeeTotalPages;
    }


    if (!employees.length) {

      tbody.innerHTML = `
        <tr>
          <td colspan="7"
              style="text-align:center;padding:24px">
            Data karyawan tidak ditemukan.
          </td>
        </tr>
      `;

      return;
    }


    tbody.innerHTML =
      employees.map(emp => {

        const id =
          Number(emp.id);

        const number =
          emp.employee_number ??
          emp.employeeNumber ??
          '-';

        const name =
          emp.name ??
          emp.employee_name ??
          '-';

        const department =
          emp.department_name ??
          emp.departmentName ??
          '-';

        const status =
          emp.status ??
          'ACTIVE';

        const statusLabel =
          status === 'ACTIVE'
            ? 'Aktif'
            : 'Nonaktif';


        return `
          <tr>

            <td>
              ${escapeHtml(
                String(number)
              )}
            </td>

            <td>
              ${escapeHtml(
                String(name)
              )}
            </td>

            <td>
              ${escapeHtml(
                String(
                  emp.email || '-'
                )
              )}
            </td>

            <td>
              ${escapeHtml(
                String(department)
              )}
            </td>

            <td>
              ${escapeHtml(
                String(
                  emp.position || '-'
                )
              )}
            </td>

            <td>
              <span class="badge ${
                status === 'ACTIVE'
                  ? 'badge-on-time'
                  : 'badge-absent'
              }">
                ${statusLabel}
              </span>
            </td>

            <td>

              <button
                class="btn btn-outline"
                onclick="editEmployee(${id})">
                Edit
              </button>

              <button
                class="btn btn-outline"
                onclick="resetEmployeePassword(${id})">
                Reset Password
              </button>

              <button
                class="btn btn-outline"
                onclick="toggleEmployeeStatus(
                  ${id},
                  '${status === 'ACTIVE'
                    ? 'INACTIVE'
                    : 'ACTIVE'}'
                )">
                ${
                  status === 'ACTIVE'
                    ? 'Nonaktifkan'
                    : 'Aktifkan'
                }
              </button>

            </td>

          </tr>
        `;

      }).join('');


  } catch (err) {

    console.error(
      'Gagal memuat karyawan:',
      err
    );

    tbody.innerHTML = `
      <tr>
        <td colspan="7"
            style="
              text-align:center;
              padding:24px;
              color:#b91c1c;">
          ${escapeHtml(
            err.message
          )}
        </td>
      </tr>
    `;
  }
}


function changeEmployeePage(direction) {

  const nextPage =
    employeePage + direction;

  if (
    nextPage < 1 ||
    nextPage > employeeTotalPages
  ) {
    return;
  }

  employeePage =
    nextPage;

  loadEmployees();
}


async function getEmployeeById(id) {

  const res =
    await fetch(
      `/api/admin/employees/${id}`
    );

  const result =
    await res.json();


  if (!res.ok || !result.success) {
    throw new Error(
      result.message ||
      'Data karyawan gagal dimuat.'
    );
  }


  return result.data;
}


// =========================================================
// 10-12. TAMBAH / EDIT KARYAWAN & RESET PASSWORD
// =========================================================
//
// Memakai modal formulir (employeeModal & resetPasswordModal) menggantikan
// rantai kotak prompt() yang sebelumnya dipakai. Formulir lebih nyaman
// di HP dan tidak diblokir oleh browser dalam aplikasi.

function isValidPasswordPolicy(password) {

  return (
    typeof password === 'string' &&
    password.length >= 12 &&
    password.length <= 128 &&
    /[a-z]/.test(password) &&
    /[A-Z]/.test(password) &&
    /[0-9]/.test(password)
  );
}

const PASSWORD_POLICY_MESSAGE =
  'Kata sandi belum sesuai ketentuan: minimal 12 karakter, ' +
  'dengan huruf kecil, huruf besar, dan angka.';

function showFormFeedback(elementId, message, type = 'danger') {

  const box =
    document.getElementById(elementId);

  if (!box) return;

  if (!message) {
    box.style.display = 'none';
    box.textContent = '';
    return;
  }

  box.style.display = 'block';
  box.textContent = message;
  box.style.background = type === 'danger' ? '#fee2e2' : '#dcfce7';
  box.style.color = type === 'danger' ? '#b91c1c' : '#15803d';
  box.style.border = type === 'danger' ? '1px solid #f87171' : '1px solid #86efac';
}

async function loadDepartmentOptions(selectedId = null) {

  const select =
    document.getElementById('employeeDepartmentSelect');

  if (!select) return;

  select.innerHTML =
    '<option value="">-- Memuat departemen... --</option>';

  try {

    const res =
      await fetch('/api/admin/departments');

    const result =
      await res.json();

    if (!res.ok || !result.success) {
      throw new Error('Daftar departemen gagal dimuat.');
    }

    const departments =
      result.data || [];

    select.innerHTML =
      '<option value="">-- Pilih Departemen --</option>' +
      departments.map(d =>
        `<option value="${escapeHtml(d.id)}">${escapeHtml(d.name)}</option>`
      ).join('');

    if (selectedId) {
      select.value = String(selectedId);
    }

  } catch (err) {

    select.innerHTML =
      '<option value="">-- Gagal memuat departemen --</option>';

    showFormFeedback('employeeFormFeedback', err.message);
  }
}

function closeEmployeeModal() {

  const modal =
    document.getElementById('employeeModal');

  if (modal) modal.style.display = 'none';
}

// Mode tambah
async function openEmployeeModal() {

  const modal =
    document.getElementById('employeeModal');

  if (!modal) return;

  document.getElementById('employeeForm').reset();
  document.getElementById('employeeId').value = '';
  document.getElementById('employeeModalTitle').textContent =
    'Tambah Guru/Karyawan Baru';
  document.getElementById('passwordGroup').style.display = '';
  document.getElementById('employeePassword').required = true;

  showFormFeedback('employeeFormFeedback', '');

  modal.style.display = 'flex';

  await loadDepartmentOptions();

  document.getElementById('employeeNip').focus();
}

// Mode edit
async function editEmployee(id) {

  const modal =
    document.getElementById('employeeModal');

  if (!modal) return;

  try {

    const emp =
      await getEmployeeById(id);

    if (!emp) {
      throw new Error('Data karyawan tidak ditemukan.');
    }

    document.getElementById('employeeForm').reset();
    document.getElementById('employeeId').value = String(id);
    document.getElementById('employeeModalTitle').textContent =
      'Edit Data Guru/Karyawan';

    // Password tidak diubah dari sini (ada tombol Reset Password terpisah)
    document.getElementById('passwordGroup').style.display = 'none';
    document.getElementById('employeePassword').required = false;

    document.getElementById('employeeNip').value =
      emp.employee_number ?? '';
    document.getElementById('employeeName').value =
      emp.name ?? '';
    document.getElementById('employeeEmail').value =
      emp.email ?? '';
    document.getElementById('employeePosition').value =
      emp.position ?? '';

    showFormFeedback('employeeFormFeedback', '');

    modal.style.display = 'flex';

    await loadDepartmentOptions(emp.department_id);

  } catch (err) {

    console.error(err);

    alert(
      err.message ||
      'Terjadi kesalahan saat memuat data karyawan.'
    );
  }
}

async function handleEmployeeSubmit(event) {

  event.preventDefault();

  const id =
    document.getElementById('employeeId').value;

  const isEdit =
    Boolean(id);

  const employeeNumber =
    document.getElementById('employeeNip').value.trim();

  const name =
    document.getElementById('employeeName').value.trim();

  const email =
    document.getElementById('employeeEmail').value.trim();

  const departmentId =
    parseInt(
      document.getElementById('employeeDepartmentSelect').value,
      10
    );

  const position =
    document.getElementById('employeePosition').value.trim();

  const password =
    document.getElementById('employeePassword').value;

  if (!employeeNumber || !name || !email) {
    showFormFeedback('employeeFormFeedback', 'NIP, nama, dan email wajib diisi.');
    return;
  }

  if (!Number.isInteger(departmentId) || departmentId <= 0) {
    showFormFeedback('employeeFormFeedback', 'Departemen wajib dipilih.');
    return;
  }

  if (!isEdit && !isValidPasswordPolicy(password)) {
    showFormFeedback('employeeFormFeedback', PASSWORD_POLICY_MESSAGE);
    return;
  }

  const submitBtn =
    document.getElementById('btnSubmitEmployee');

  submitBtn.disabled = true;
  submitBtn.textContent = 'Menyimpan...';

  try {

    const payload = isEdit
      ? { employeeNumber, name, email, departmentId, position }
      : { employeeNumber, name, email, departmentId, position, initialPassword: password };

    const res =
      await fetch(
        isEdit
          ? `/api/admin/employees/${id}`
          : '/api/admin/employees',
        {
          method: isEdit ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        }
      );

    const result =
      await res.json().catch(() => ({}));

    if (!res.ok || !result.success) {
      throw new Error(
        result.message ||
        (isEdit
          ? 'Gagal memperbarui data karyawan.'
          : 'Gagal menambahkan guru/karyawan.')
      );
    }

    closeEmployeeModal();

    alert(
      isEdit
        ? 'Data karyawan berhasil diperbarui.'
        : 'Guru/karyawan berhasil ditambahkan!\n\n' +
          'Pastikan akun diberi informasi login melalui cara yang aman.'
    );

    if (!isEdit) employeePage = 1;

    await loadEmployees();

    // Dropdown departemen di filter absensi/pegawai tidak berubah,
    // tetapi metrik total karyawan bisa berubah.
    loadDashboardMetrics();

  } catch (err) {

    showFormFeedback('employeeFormFeedback', err.message);

  } finally {

    submitBtn.disabled = false;
    submitBtn.textContent = 'Simpan Data';
  }
}


// ---------- Reset password ----------

function closeResetPasswordModal() {

  const modal =
    document.getElementById('resetPasswordModal');

  if (modal) modal.style.display = 'none';
}

async function resetEmployeePassword(id) {

  const modal =
    document.getElementById('resetPasswordModal');

  if (!modal) return;

  try {

    const emp =
      await getEmployeeById(id);

    document.getElementById('resetPasswordForm').reset();
    document.getElementById('resetPasswordEmployeeId').value = String(id);
    document.getElementById('resetPasswordEmployeeName').textContent =
      emp?.name || 'Karyawan';

    showFormFeedback('resetPasswordFeedback', '');

    modal.style.display = 'flex';

    document.getElementById('newPassword').focus();

  } catch (err) {

    console.error(err);

    alert(
      err.message ||
      'Terjadi kesalahan saat memuat data karyawan.'
    );
  }
}

async function handleResetPasswordSubmit(event) {

  event.preventDefault();

  const id =
    document.getElementById('resetPasswordEmployeeId').value;

  const newPassword =
    document.getElementById('newPassword').value;

  if (!isValidPasswordPolicy(newPassword)) {
    showFormFeedback('resetPasswordFeedback', PASSWORD_POLICY_MESSAGE);
    return;
  }

  const name =
    document.getElementById('resetPasswordEmployeeName').textContent;

  if (
    !confirm(
      `Yakin ingin mengganti password ${name}? ` +
      'Semua sesi login akun ini akan dikeluarkan.'
    )
  ) {
    return;
  }

  const submitBtn =
    document.getElementById('btnSubmitResetPassword');

  submitBtn.disabled = true;
  submitBtn.textContent = 'Menyimpan...';

  try {

    const res =
      await fetch(
        `/api/admin/employees/${id}/reset-password`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ newPassword })
        }
      );

    const result =
      await res.json().catch(() => ({}));

    if (!res.ok || !result.success) {
      throw new Error(
        result.message ||
        'Gagal mereset password.'
      );
    }

    closeResetPasswordModal();

    alert(
      'Password berhasil diganti.\n\n' +
      'Sampaikan password baru kepada pemilik akun melalui cara yang aman.'
    );

  } catch (err) {

    showFormFeedback('resetPasswordFeedback', err.message);

  } finally {

    submitBtn.disabled = false;
    submitBtn.textContent = 'Reset Password';
  }
}


// =========================================================
// 13. AKTIF / NONAKTIF KARYAWAN
// =========================================================

async function toggleEmployeeStatus(
  id,
  status
) {

  const label =
    status === 'ACTIVE'
      ? 'mengaktifkan'
      : 'menonaktifkan';


  if (
    !confirm(
      `Yakin ingin ${label} akun ini?`
    )
  ) {
    return;
  }


  try {

    const res =
      await fetch(
        `/api/admin/employees/${id}/status`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type':
              'application/json'
          },
          body: JSON.stringify({
            status
          })
        }
      );


    const result =
      await res.json();


    if (!res.ok || !result.success) {
      throw new Error(
        result.message ||
        'Gagal mengubah status akun.'
      );
    }


    await loadEmployees();


  } catch (err) {

    console.error(err);

    alert(
      err.message ||
      'Terjadi kesalahan saat mengubah status.'
    );
  }
}


// =========================================================
// 14. TAB NAVIGATION
// =========================================================

function switchTab(tab) {

  const tabs = {

    attendance: {
      content:
        'tabContentAttendance',
      button:
        'tabBtnAttendance'
    },

    employees: {
      content:
        'tabContentEmployees',
      button:
        'tabBtnEmployees'
    },

    leave: {
      content:
        'tabContentLeave',
      button:
        'tabBtnLeave'
    },

    audit: {
      content:
        'tabContentAudit',
      button:
        'tabBtnAudit'
    }

  };


  const selected =
    tabs[tab];


  if (!selected) {

    console.error(
      'Tab tidak dikenal:',
      tab
    );

    return;
  }


  Object.values(tabs)
    .forEach(
      ({
        content,
        button
      }) => {

        const panel =
          document.getElementById(
            content
          );

        const tabButton =
          document.getElementById(
            button
          );


        if (panel) {
          panel.style.display =
            'none';
        }


        if (tabButton) {

          tabButton.classList
            .remove('active');

          tabButton.setAttribute(
            'aria-selected',
            'false'
          );
        }

      }
    );


  const panel =
    document.getElementById(
      selected.content
    );


  const tabButton =
    document.getElementById(
      selected.button
    );


  if (!panel) {

    console.error(
      'Panel tab tidak ditemukan:',
      selected.content
    );

    return;
  }


  panel.style.display =
    'block';


  if (tabButton) {

    tabButton.classList
      .add('active');

    tabButton.setAttribute(
      'aria-selected',
      'true'
    );
  }


  if (tab === 'attendance') {

    loadDashboardMetrics();
    loadAttendanceTable();

  } else if (tab === 'employees') {

    loadEmployees();

  } else if (tab === 'leave') {

    loadAdminLeave();

  } else if (tab === 'audit') {

    loadAuditLogs();
  }
}


// =========================================================
// 15. VERIFIKASI IZIN / SAKIT
// =========================================================

async function loadAdminLeave() {

  const tableBody =
    document.getElementById(
      'adminLeaveTableBody'
    );

  const statusFilter =
    document.getElementById(
      'leaveStatusFilter'
    );


  if (!tableBody) {

    console.error(
      'Tabel pengajuan izin tidak ditemukan.'
    );

    return;
  }


  tableBody.innerHTML = `
    <tr>
      <td colspan="8"
          style="text-align:center;padding:24px">
        Memuat data pengajuan...
      </td>
    </tr>
  `;


  try {

    const params =
      new URLSearchParams({
        status:
          statusFilter?.value ||
          'PENDING',
        page: '1',
        limit: '20'
      });


    const res =
      await fetch(
        `/api/admin/leave?${params.toString()}`
      );


    const result =
      await res.json();


    if (!res.ok || !result.success) {

      throw new Error(
        result.message ||
        'Gagal memuat pengajuan.'
      );
    }


    const requests =
      Array.isArray(result.data)
        ? result.data
        : [];


    if (!requests.length) {

      tableBody.innerHTML = `
        <tr>
          <td colspan="8"
              style="text-align:center;padding:24px">
            Belum ada pengajuan izin atau sakit.
          </td>
        </tr>
      `;

      return;
    }


    tableBody.innerHTML =
      requests.map(item => {

        const id =
          Number(item.id);


        const tanggal =
          `${item.start_date || '-'} s.d. ${
            item.end_date || '-'
          }`;


        const statusLabel = {

          PENDING:
            'Menunggu',

          APPROVED:
            'Disetujui',

          REJECTED:
            'Ditolak'

        }[
          item.status
        ] || item.status;


        const actions =
          item.status === 'PENDING'

            ? `
              <button
                class="btn btn-outline"
                onclick="reviewAdminLeave(
                  ${id},
                  'APPROVED'
                )">
                Setujui
              </button>

              <button
                class="btn btn-outline"
                onclick="reviewAdminLeave(
                  ${id},
                  'REJECTED'
                )">
                Tolak
              </button>
            `

            : '-';


        return `
          <tr>

            <td>
              ${escapeHtml(
                String(
                  item.employee_number ||
                  '-'
                )
              )}
            </td>

            <td>
              ${escapeHtml(
                String(
                  item.employee_name ||
                  '-'
                )
              )}
            </td>

            <td>
              ${escapeHtml(
                String(
                  item.department_name ||
                  '-'
                )
              )}
            </td>

            <td>
              ${escapeHtml(
                String(
                  item.leave_type ||
                  '-'
                )
              )}
            </td>

            <td>
              ${escapeHtml(
                tanggal
              )}
            </td>

            <td>
              ${escapeHtml(
                String(
                  item.reason ||
                  '-'
                )
              )}
            </td>

            <td>
              ${
                item.has_attachment
                  ? 'Ada lampiran'
                  : 'Tidak ada lampiran'
              }

              <br>

              ${escapeHtml(
                String(
                  statusLabel
                )
              )}
            </td>

            <td>
              ${actions}
            </td>

          </tr>
        `;

      }).join('');


  } catch (err) {

    console.error(
      'Gagal memuat pengajuan izin:',
      err
    );


    tableBody.innerHTML = `
      <tr>
        <td colspan="8"
            style="
              text-align:center;
              padding:24px;
              color:#b91c1c;">
          Gagal memuat data pengajuan:
          ${escapeHtml(
            err.message
          )}
        </td>
      </tr>
    `;
  }
}


async function reviewAdminLeave(
  leaveId,
  status
) {

  let note = '';


  if (status === 'REJECTED') {

    const inputNote =
      prompt(
        'Masukkan alasan penolakan:'
      );


    if (inputNote === null) {
      return;
    }


    note =
      inputNote.trim();


    if (!note) {

      alert(
        'Alasan penolakan wajib diisi.'
      );

      return;
    }


    if (note.length > 500) {

      alert(
        'Alasan penolakan maksimal 500 karakter.'
      );

      return;
    }

  } else {

    if (
      !confirm(
        'Yakin ingin menyetujui pengajuan ini?'
      )
    ) {
      return;
    }
  }


  try {

    const res =
      await fetch(
        `/api/admin/leave/${leaveId}/status`,
        {
          method: 'PUT',
          headers: {
            'Content-Type':
              'application/json'
          },
          body: JSON.stringify({
            status,
            note
          })
        }
      );


    const result =
      await res.json();


    if (!res.ok || !result.success) {

      throw new Error(
        result.message ||
        'Gagal memproses pengajuan.'
      );
    }


    alert(
      result.message ||
      'Status pengajuan berhasil diperbarui.'
    );


    await loadAdminLeave();


  } catch (err) {

    console.error(
      'Gagal memproses pengajuan:',
      err
    );


    alert(
      err.message ||
      'Terjadi kesalahan saat memproses pengajuan.'
    );
  }
}


// =========================================================
// 16. STATUS UNTUK EXPORT
// =========================================================

function getAttendanceStatusLabel(
  status,
  checkInTime
) {

  if (!checkInTime) {
    return 'Belum Absen';
  }


  if (status === 'ON_TIME') {
    return 'Tepat Waktu';
  }


  if (status === 'LATE') {
    return 'Terlambat';
  }


  return status || '-';
}


/**
 * Label status untuk ekspor, memperhitungkan izin/sakit/cuti.
 */
function getRowStatusLabel(item) {
  if (isLeaveRow(item)) {
    return leaveLabel(item.leave_type);
  }
  return getAttendanceStatusLabel(
    item.check_in_status,
    item.check_in_time
  );
}

function getRowCheckOutLabel(item) {
  if (isLeaveRow(item)) {
    return '-';
  }
  return getCheckOutStatusLabel(
    item.check_out_status,
    item.check_out_time
  );
}


function getCheckOutStatusLabel(
  status,
  checkOutTime
) {

  if (!checkOutTime) {
    return 'Belum Check-Out';
  }


  if (status === 'COMPLETED') {
    return 'Selesai';
  }


  return status || '-';
}


// =========================================================
// 17. EXPORT CSV
// =========================================================

function exportToCSV() {

  if (!currentAttendanceData.length) {

    alert(
      'Tidak ada data untuk diekspor.'
    );

    return;
  }


  const startDate =
    filterStartDate.value;

  const endDate =
    filterEndDate.value;


  const csvCell =
    value => {

      const text =
        String(value ?? '');

      return `"${text.replace(
        /"/g,
        '""'
      )}"`;
    };


  const headers = [

    'NIK',
    'Tanggal',
    'Nama Karyawan',
    'Departemen',
    'Jabatan',
    'Check-In',
    'Status Masuk',
    'Check-Out',
    'Status Pulang'

  ];


  const rows =
    currentAttendanceData.map(
      item => [

        item.employee_number ?? '-',

        item.attendance_date ?? '-',

        item.name ?? '-',

        item.department_name ?? '-',

        item.position ?? '-',

        item.check_in_time
          ? formatAttendanceTime(
              item.check_in_time
            )
          : '-',

        getRowStatusLabel(item),

        item.check_out_time
          ? formatAttendanceTime(
              item.check_out_time
            )
          : '-',

        getRowCheckOutLabel(item)

      ]
    );


  const csvContent = [

    headers
      .map(csvCell)
      .join(','),

    ...rows.map(
      row =>
        row
          .map(csvCell)
          .join(',')
    )

  ].join('\r\n');


  const blob =
    new Blob(
      ['\uFEFF', csvContent],
      {
        type:
          'text/csv;charset=utf-8;'
      }
    );


  const url =
    URL.createObjectURL(blob);


  const a =
    document.createElement('a');


  a.href = url;


  a.download =
    `Rekap_Presensi_${startDate}_sampai_${endDate}.csv`;


  document.body.appendChild(a);

  a.click();

  document.body.removeChild(a);


  URL.revokeObjectURL(url);
}


// =========================================================
// 18. EXPORT PDF
// =========================================================

function exportToPDF() {

  if (!currentAttendanceData.length) {

    alert(
      'Tidak ada data untuk diekspor.'
    );

    return;
  }


  if (
    !window.jspdf ||
    !window.jspdf.jsPDF
  ) {

    alert(
      'Library PDF belum berhasil dimuat. Periksa koneksi internet.'
    );

    return;
  }


  const {
    jsPDF
  } =
    window.jspdf;


  const doc =
    new jsPDF({
      orientation:
        'landscape',
      unit:
        'mm',
      format:
        'a4'
    });


  if (
    typeof doc.autoTable !==
    'function'
  ) {

    alert(
      'Fitur tabel PDF belum berhasil dimuat. Muat ulang halaman.'
    );

    return;
  }


  const startDate =
    filterStartDate.value;

  const endDate =
    filterEndDate.value;


  doc.setFontSize(16);

  doc.text(
    'LAPORAN REKAP PRESENSI KARYAWAN',
    14,
    15
  );


  doc.setFontSize(10);

  doc.text(
    'SMP Al Falah Assalam Tropodo',
    14,
    22
  );


  doc.text(
    `Periode: ${startDate} s.d. ${endDate}`,
    14,
    28
  );


  doc.text(
    `Jumlah catatan: ${currentAttendanceData.length}`,
    14,
    34
  );


  const headers = [[

    'NIK',
    'Tanggal',
    'Nama',
    'Departemen',
    'Jabatan',
    'Check-In',
    'Status Masuk',
    'Check-Out',
    'Status Pulang'

  ]];


  const rows =
    currentAttendanceData.map(
      item => [

        item.employee_number ?? '-',

        item.attendance_date ?? '-',

        item.name ?? '-',

        item.department_name ?? '-',

        item.position ?? '-',

        item.check_in_time
          ? formatAttendanceTime(
              item.check_in_time
            )
          : '-',

        getRowStatusLabel(item),

        item.check_out_time
          ? formatAttendanceTime(
              item.check_out_time
            )
          : '-',

        getRowCheckOutLabel(item)

      ]
    );


  doc.autoTable({

    head:
      headers,

    body:
      rows,

    startY:
      40,

    theme:
      'grid',

    styles: {
      fontSize:
        7,
      cellPadding:
        2,
      overflow:
        'linebreak'
    },

    headStyles: {
      fillColor:
        [10, 61, 36],
      textColor:
        255
    },

    margin: {
      left:
        10,
      right:
        10
    }

  });


  doc.save(
    `Rekap_Presensi_${startDate}_sampai_${endDate}.pdf`
  );
}


// =========================================================
// 19. EXPORT EXCEL
// =========================================================

function exportToExcel() {

  if (!currentAttendanceData.length) {

    alert(
      'Tidak ada data untuk diekspor.'
    );

    return;
  }


  if (!window.XLSX) {

    alert(
      'Library Excel belum berhasil dimuat. Periksa koneksi internet.'
    );

    return;
  }


  const startDate =
    filterStartDate.value;

  const endDate =
    filterEndDate.value;


  const headers = [

    'NIK',
    'Tanggal',
    'Nama Karyawan',
    'Departemen',
    'Jabatan',
    'Check-In',
    'Status Masuk',
    'Check-Out',
    'Status Pulang'

  ];


  const rows =
    currentAttendanceData.map(
      item => [

        item.employee_number ?? '-',

        item.attendance_date ?? '-',

        item.name ?? '-',

        item.department_name ?? '-',

        item.position ?? '-',

        item.check_in_time
          ? formatAttendanceTime(
              item.check_in_time
            )
          : '-',

        getRowStatusLabel(item),

        item.check_out_time
          ? formatAttendanceTime(
              item.check_out_time
            )
          : '-',

        getRowCheckOutLabel(item)

      ]
    );


  const worksheet =
    XLSX.utils.aoa_to_sheet([

      [
        'LAPORAN REKAP PRESENSI KARYAWAN'
      ],

      [
        'SMP Al Falah Assalam Tropodo'
      ],

      [
        `Periode: ${startDate} s.d. ${endDate}`
      ],

      [],

      headers,

      ...rows

    ]);


  worksheet['!cols'] = [

    { wch: 16 },
    { wch: 14 },
    { wch: 28 },
    { wch: 22 },
    { wch: 20 },
    { wch: 14 },
    { wch: 16 },
    { wch: 14 },
    { wch: 18 }

  ];


  worksheet['!autofilter'] = {

    ref:
      `A5:I${rows.length + 5}`

  };


  const workbook =
    XLSX.utils.book_new();


  XLSX.utils.book_append_sheet(
    workbook,
    worksheet,
    'Rekap Presensi'
  );


  XLSX.writeFile(
    workbook,
    `Rekap_Presensi_${startDate}_sampai_${endDate}.xlsx`
  );
}


// =========================================================
// 20. LOGOUT
// =========================================================

async function handleLogout() {

  try {

    await fetch(
      '/api/auth/logout',
      {
        method: 'POST'
      }
    );

    window.location.href =
      '/login';

  } catch (err) {

    window.location.href =
      '/login';
  }
}


// =========================================================
// 21. ESCAPE HTML
// =========================================================

function escapeHtml(value) {

  if (
    value === null ||
    value === undefined
  ) {
    return '';
  }


  return String(value)

    .replace(
      /&/g,
      '&amp;'
    )

    .replace(
      /</g,
      '&lt;'
    )

    .replace(
      />/g,
      '&gt;'
    )

    .replace(
      /"/g,
      '&quot;'
    )

    .replace(
      /'/g,
      '&#39;'
    );
}


// =========================================================
// 22. EVENT LISTENER
// =========================================================

filterStartDate?.addEventListener(
  'change',
  applyFilters
);


filterEndDate?.addEventListener(
  'change',
  applyFilters
);


filterDepartment?.addEventListener(
  'change',
  applyFilters
);


filterStatus?.addEventListener(
  'change',
  applyFilters
);


filterSearch?.addEventListener(
  'keydown',
  e => {

    if (e.key === 'Enter') {
      applyFilters();
    }

  }
);


// =========================================================
// 23. FILTER KARYAWAN
// =========================================================

document
  .getElementById(
    'employeeSearch'
  )
  ?.addEventListener(
    'keydown',
    event => {

      if (event.key === 'Enter') {

        employeePage = 1;

        loadEmployees();
      }

    }
  );


document
  .getElementById(
    'employeeDepartment'
  )
  ?.addEventListener(
    'change',
    () => {

      employeePage = 1;

      loadEmployees();
    }
  );


document
  .getElementById(
    'employeeStatus'
  )
  ?.addEventListener(
    'change',
    () => {

      employeePage = 1;

      loadEmployees();
    }
  );


// =========================================================
// 24. FILTER IZIN / SAKIT
// =========================================================

document
  .getElementById(
    'leaveStatusFilter'
  )
  ?.addEventListener(
    'change',
    () =>
      loadAdminLeave()
  );


// =========================================================
// 25. JALANKAN SAAT HALAMAN DIBUKA
// =========================================================

checkAdminAuth();   

// =========================================================
// 26. FITUR INPUT / EDIT ABSENSI MANUAL OLEH ADMIN
// =========================================================
//
// Dibuka dari dua tempat:
//  1. Tombol "Input Absen Manual" di toolbar  -> pilih pegawai & tanggal bebas
//  2. Tombol "Edit / Input" pada baris tabel  -> pegawai & tanggal terkunci
//
// Backend: POST /api/admin/attendance/manual
// Dropdown: GET  /api/admin/employee-options

function toTimeInputValue(value) {
  if (!value) return '';
  const text = String(value).trim();
  const m = text.match(/^(\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return '';
  return `${m[1]}:${m[2]}:${m[3] || '00'}`;
}

function todayInputValue() {
  // YYYY-MM-DD menurut zona waktu Jakarta
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
}

async function populateManualEmployeeDropdown(selectedId = null, fallbackRow = null) {
  const select = document.getElementById('manualEmpSelect');
  if (!select) return;

  select.innerHTML = '<option value="">-- Memuat daftar pegawai... --</option>';

  let employees = [];
  try {
    const res = await fetch('/api/admin/employee-options');
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.message || 'Gagal memuat daftar pegawai.');
    }
    employees = Array.isArray(data.data) ? data.data : [];
  } catch (err) {
    console.error('Gagal memuat daftar pegawai untuk modal manual:', err);
    showManualFeedback(err.message || 'Gagal memuat daftar pegawai.', 'danger');
  }

  // Pastikan pegawai dari baris tabel selalu ada di dropdown
  if (
    selectedId &&
    fallbackRow &&
    !employees.some(e => String(e.id) === String(selectedId))
  ) {
    employees.unshift({
      id: selectedId,
      name: fallbackRow.name,
      employee_number: fallbackRow.employee_number,
      position: fallbackRow.position,
      department_name: fallbackRow.department_name
    });
  }

  select.innerHTML =
    '<option value="">-- Pilih Pegawai / Guru --</option>' +
    employees.map(e => {
      const extra = e.position || e.department_name || 'Pegawai';
      return `<option value="${escapeHtml(e.id)}">${escapeHtml(e.name)} (${escapeHtml(e.employee_number)}) - ${escapeHtml(extra)}</option>`;
    }).join('');

  if (selectedId) {
    select.value = String(selectedId);
  }
}

/**
 * @param {object|null} row  Baris dari tabel absensi (opsional).
 */
async function openManualAttendanceModal(row = null) {
  const modal = document.getElementById('manualAttendanceModal');
  if (!modal) return;

  const feedback = document.getElementById('manualAttFeedback');
  const title = document.getElementById('manualAttendanceModalTitle');
  const empSelect = document.getElementById('manualEmpSelect');
  const dateInput = document.getElementById('manualAttDate');
  const inTimeInput = document.getElementById('manualCheckInTime');
  const inStatusSelect = document.getElementById('manualCheckInStatus');
  const outTimeInput = document.getElementById('manualCheckOutTime');
  const outStatusSelect = document.getElementById('manualCheckOutStatus');
  const reasonInput = document.getElementById('manualReason');

  // Argumen bukan objek baris (mis. event dari onclick tanpa argumen)
  if (!row || typeof row !== 'object' || !row.employee_id) {
    row = null;
  }

  if (feedback) {
    feedback.style.display = 'none';
    feedback.textContent = '';
  }

  const fromRow = Boolean(row);

  if (fromRow) {
    const hasRecord = Boolean(row.check_in_time || row.check_out_time);
    title.textContent = `${hasRecord ? 'Edit' : 'Input'} Absensi: ${row.name || 'Pegawai'}`;

    dateInput.value = formatAttendanceDate(row.attendance_date);
    inTimeInput.value = toTimeInputValue(row.check_in_time) || '07:30:00';
    outTimeInput.value = toTimeInputValue(row.check_out_time);
  } else {
    title.textContent = 'Input Absensi Manual Baru';

    const rangeEnd = filterEndDate && filterEndDate.value ? filterEndDate.value : '';
    dateInput.value = rangeEnd || todayInputValue();
    inTimeInput.value = '07:30:00';
    outTimeInput.value = '';
  }

  inStatusSelect.value = 'AUTO';
  outStatusSelect.value = 'AUTO';
  reasonInput.value = '';

  // Pegawai & tanggal dikunci saat mengedit baris tertentu
  empSelect.disabled = fromRow;
  dateInput.readOnly = fromRow;
  dateInput.max = '';

  modal.style.display = 'flex';

  await populateManualEmployeeDropdown(fromRow ? row.employee_id : null, row);
  (fromRow ? inTimeInput : empSelect).focus();
}

function closeManualAttendanceModal() {
  const modal = document.getElementById('manualAttendanceModal');
  if (modal) modal.style.display = 'none';
}

async function handleManualAttendanceSubmit(event) {
  event.preventDefault();

  const submitBtn = document.getElementById('btnSubmitManualAtt');
  const employeeId = document.getElementById('manualEmpSelect').value;
  const attendanceDate = document.getElementById('manualAttDate').value;
  const checkInTime = document.getElementById('manualCheckInTime').value;
  const checkInStatus = document.getElementById('manualCheckInStatus').value;
  const checkOutTime = document.getElementById('manualCheckOutTime').value;
  const checkOutStatus = document.getElementById('manualCheckOutStatus').value;
  const reason = document.getElementById('manualReason').value.trim();

  if (!employeeId) {
    showManualFeedback('Pilih pegawai terlebih dahulu.', 'danger');
    return;
  }
  if (!attendanceDate) {
    showManualFeedback('Tanggal absensi wajib diisi.', 'danger');
    return;
  }
  if (!checkInTime) {
    showManualFeedback('Jam masuk wajib diisi.', 'danger');
    return;
  }
  if (checkOutTime && checkOutTime <= checkInTime) {
    showManualFeedback('Jam pulang harus lebih akhir dari jam masuk.', 'danger');
    return;
  }

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Menyimpan...';
  }

  try {
    const res = await fetch('/api/admin/attendance/manual', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        employee_id: parseInt(employeeId, 10),
        attendance_date: attendanceDate,
        // Selalu kirim kedua field: nilai kosong = hapus jam tersebut
        check_in_time: checkInTime,
        check_in_status: checkInStatus,
        check_out_time: checkOutTime || null,
        check_out_status: checkOutStatus,
        reason: reason || 'Input manual oleh Admin'
      })
    });

    const data = await res.json().catch(() => ({}));

    if (!res.ok || !data.success) {
      throw new Error(data.message || 'Gagal menyimpan absensi manual.');
    }

    closeManualAttendanceModal();
    alert(data.message || 'Absensi manual berhasil disimpan.');

    // Muat ulang tabel, metrik, dan log audit
    loadDashboardMetrics();
    loadAttendanceTable();
    if (typeof loadAuditLogs === 'function') loadAuditLogs();
  } catch (err) {
    showManualFeedback(err.message, 'danger');
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Simpan Absensi';
    }
  }
}

function showManualFeedback(msg, type = 'danger') {
  const feedback = document.getElementById('manualAttFeedback');
  if (!feedback) return;
  feedback.style.display = 'block';
  feedback.className = type === 'danger' ? 'alert alert-danger' : 'alert alert-success';
  feedback.style.background = type === 'danger' ? '#fee2e2' : '#dcfce7';
  feedback.style.color = type === 'danger' ? '#b91c1c' : '#15803d';
  feedback.style.border = type === 'danger' ? '1px solid #f87171' : '1px solid #86efac';
  feedback.textContent = msg;
}

// Tombol "Edit / Input" pada baris tabel (event delegation)
if (attendanceTableBody) {
  attendanceTableBody.addEventListener('click', (event) => {
    const btn = event.target.closest('.js-manual-edit');
    if (!btn) return;

    const row = currentAttendanceData[Number(btn.dataset.rowIndex)];
    if (row) openManualAttendanceModal(row);
  });
}

// Tutup modal: tombol Esc atau klik area gelap di luar kotak
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  const modal = document.getElementById('manualAttendanceModal');
  if (modal && modal.style.display !== 'none') closeManualAttendanceModal();
});

const manualModalEl = document.getElementById('manualAttendanceModal');
if (manualModalEl) {
  manualModalEl.addEventListener('mousedown', (event) => {
    if (event.target === manualModalEl) closeManualAttendanceModal();
  });
}



// =========================================================
// 27. HELPER TAMPILAN RESPONSIF (HP / TABLET)
// =========================================================
//
// 1. Tabel -> kartu di layar kecil. CSS memakai atribut data-label
//    pada tiap <td>, diisi otomatis dari teks <th> kolom yang sama,
//    jadi fungsi render tabel yang sudah ada tidak perlu diubah.
// 2. Mengunci scroll halaman saat modal terbuka.

function labelTableRows(table) {

  const tbody =
    table.querySelector('tbody');

  if (!tbody) return;

  const headers =
    Array.from(
      table.querySelectorAll('thead th')
    ).map(th => th.textContent.trim());

  const apply = () => {

    tbody.querySelectorAll(':scope > tr')
      .forEach(row => {

        let col = 0;

        row.querySelectorAll(':scope > td')
          .forEach(cell => {

            // Baris pesan ("Memuat...", "Tidak ada data") membentang
            // beberapa kolom dan tidak diberi label.
            if (cell.colSpan > 1) {
              col += cell.colSpan;
              return;
            }

            const label =
              headers[col] || '';

            col += 1;

            if (!label) return;

            cell.setAttribute('data-label', label);

            // Bungkus isi sel agar tata letak kartu rapi.
            // Di desktop pembungkus ini tidak berpengaruh (display: contents).
            if (!cell.querySelector(':scope > .cell-value')) {

              const wrapper =
                document.createElement('div');

              wrapper.className = 'cell-value';

              while (cell.firstChild) {
                wrapper.appendChild(cell.firstChild);
              }

              cell.appendChild(wrapper);
            }
          });
      });
  };

  apply();

  // Hanya memantau pergantian baris <tr> (bukan isi di dalam sel)
  new MutationObserver(apply)
    .observe(tbody, { childList: true });
}

document
  .querySelectorAll('.custom-table')
  .forEach(labelTableRows);


function syncModalScrollLock() {

  const anyOpen =
    Array.from(document.querySelectorAll('.modal'))
      .some(modal =>
        modal.style.display &&
        modal.style.display !== 'none'
      );

  document.body.classList.toggle('modal-open', anyOpen);
}

const modalScrollObserver =
  new MutationObserver(syncModalScrollLock);

document
  .querySelectorAll('.modal')
  .forEach(modal =>
    modalScrollObserver.observe(
      modal,
      { attributes: true, attributeFilter: ['style'] }
    )
  );


// Rekap bulanan menggunakan filter departemen dan pencarian yang sedang dipilih.
let monthlyReportData = null;
const monthlyStatusLabels = {
  PRESENT: 'Hadir', IZIN: 'Izin disetujui', SAKIT: 'Sakit disetujui',
  CUTI: 'Cuti disetujui', ABSENT: 'Tidak masuk', OFF: 'Hari libur',
  FUTURE: 'Belum tiba', PENDING: 'Belum absen hari ini'
};
async function loadMonthlyReport() {
  const month = document.getElementById('monthlyMonth').value;
  const message = document.getElementById('monthlyMessage');
  const table = document.getElementById('monthlyTable');
  if (!month) { message.textContent = 'Pilih bulan terlebih dahulu.'; return; }
  const params = new URLSearchParams({ month });
  if (filterDepartment.value) params.set('departmentId', filterDepartment.value);
  if (filterSearch.value.trim()) params.set('search', filterSearch.value.trim());
  message.textContent = 'Memuat rekap...';
  table.innerHTML = '';
  monthlyReportData = null;
  try {
    const response = await fetch(`/api/admin/attendance/monthly?${params}`);
    const result = await response.json();
    if (!response.ok || !result.success) throw new Error(result.message || 'Gagal memuat rekap.');
    monthlyReportData = result;
    message.textContent = result.data.length ? `${result.data.length} pegawai · geser tabel ke samping untuk melihat tanggal` : 'Tidak ada pegawai yang cocok.';
    const heading = Array.from({ length: result.dayCount }, (_, index) => `<th scope="col">${index + 1}</th>`).join('');
    const rows = result.data.map(employee => {
      const cells = employee.days.map(day => {
        const label = `${day.date}: ${monthlyStatusLabels[day.status]}`;
        const time = day.status === 'PRESENT' && day.check_in_time ? String(day.check_in_time).slice(0, 5) : '';
        return `<td class="monthly-day monthly-${day.status.toLowerCase()}" title="${escapeHtml(label)}" aria-label="${escapeHtml(label)}">${escapeHtml(time)}</td>`;
      }).join('');
      const totals = employee.totals;
      return `<tr><th scope="row" class="monthly-name"><strong>${escapeHtml(employee.name)}</strong><small>${escapeHtml(employee.employee_number)}</small></th><td>${totals.present}</td><td>${totals.izin}</td><td>${totals.sakit}</td><td>${totals.cuti}</td><td>${totals.absent}</td>${cells}</tr>`;
    }).join('');
    table.innerHTML = `<thead><tr><th scope="col" class="monthly-name">Pegawai</th><th>Masuk</th><th>Izin</th><th>Sakit</th><th>Cuti</th><th>Tidak masuk</th>${heading}</tr></thead><tbody>${rows}</tbody>`;
  } catch (error) {
    message.textContent = error.message || 'Gagal memuat rekap.';
  }
}
async function exportMonthlyZip() {
  const month = document.getElementById('monthlyMonth').value;
  if (!month) { alert('Pilih bulan terlebih dahulu.'); return; }
  if (!window.JSZip || !window.jspdf?.jsPDF) {
    alert('Library ZIP atau PDF belum tersedia. Periksa koneksi internet lalu muat ulang halaman.');
    return;
  }
  const button = document.getElementById('monthlyExport');
  button.disabled = true;
  button.textContent = 'Menyiapkan laporan...';
  try {
    // ZIP selalu mencakup semua pegawai aktif, tanpa filter pencarian di tabel.
    const response = await fetch(`/api/admin/attendance/monthly?${new URLSearchParams({ month })}`);
    const result = await response.json();
    if (!response.ok || !result.success) throw new Error(result.message || 'Gagal memuat laporan.');
    if (!result.data.length) throw new Error('Tidak ada pegawai aktif untuk diunduh.');
    const zip = new JSZip();
    const monthDate = new Date(`${month}-01T00:00:00Z`);
    const monthName = new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(monthDate);
    const shortTime = value => value ? String(value).slice(0, 5) : '';
    for (const person of result.data) {
      const doc = new window.jspdf.jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
      if (typeof doc.autoTable !== 'function') throw new Error('Library tabel PDF belum tersedia. Muat ulang halaman.');
      doc.setFont('helvetica', 'bold'); doc.setFontSize(12);
      doc.text(`Laporan Kehadiran Bulanan - ${person.name} - ${monthName}`, 148.5, 11, { align: 'center' });
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8);
      doc.text(`NIK: ${person.employee_number}    Periode: ${month}-01 s.d. ${month}-${String(result.dayCount).padStart(2, '0')}`, 10, 17);
      const body = person.days.map(day => {
        const date = new Date(`${day.date}T00:00:00Z`);
        const formattedDate = new Intl.DateTimeFormat('id-ID', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }).format(date);
        const checkIn = shortTime(day.check_in_time), checkOut = shortTime(day.check_out_time);
        const late = day.check_in_status === 'LATE';
        let status = monthlyStatusLabels[day.status] || day.status;
        if (day.status === 'PRESENT') status = late ? 'Terlambat' : 'Tepat waktu';
        const checkOutStatus = checkOut ? (checkOut < shortTime(result.checkOutStart) ? 'Pulang awal' : 'Pulang') : '';
        return [formattedDate, shortTime(result.checkInLimit), checkIn, status,
          checkIn ? (late ? 'Ya' : 'Tidak') : '', shortTime(result.checkOutStart), checkOut, checkOutStatus, day.duration || ''];
      });
      doc.autoTable({ startY: 21, head: [['Tanggal', 'Batas masuk', 'Scan masuk', 'Status', 'Terlambat', 'Mulai pulang', 'Scan pulang', 'Pulang awal', 'Durasi kerja']], body,
        theme: 'grid', margin: { left: 10, right: 10, bottom: 19 }, styles: { fontSize: 6.8, cellPadding: 0.75, lineColor: [100, 100, 100], lineWidth: 0.1, textColor: [20, 20, 20] },
        headStyles: { fillColor: [227, 238, 224], textColor: [10, 55, 30], fontStyle: 'bold' },
        columnStyles: { 0: { cellWidth: 38 }, 3: { cellWidth: 37 } }
      });
      const totals = person.totals;
      let totalY = doc.lastAutoTable.finalY + 6;
      if (totalY + 5 > doc.internal.pageSize.getHeight() - 8) { doc.addPage(); totalY = 12; }
      doc.setFontSize(8);
      doc.text(`Masuk: ${totals.present}   Izin: ${totals.izin}   Sakit: ${totals.sakit}   Cuti: ${totals.cuti}   Tidak masuk: ${totals.absent}`, 10, totalY);
      doc.text('Durasi kerja = scan pulang dikurangi scan masuk. Kehadiran lengkap memerlukan kedua scan.', 10, totalY + 5);
      const safeName = `${person.employee_number}_${person.name}`.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').trim();
      zip.file(`${safeName}_${person.id}.pdf`, doc.output('arraybuffer'));
    }
    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a'); link.href = url; link.download = `laporan-kehadiran-${month}.zip`; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) {
    console.error('Gagal membuat ZIP laporan:', error);
    alert(error.message || 'Gagal membuat ZIP laporan.');
  } finally {
    button.disabled = false;
    button.textContent = 'Unduh ZIP laporan PDF';
  }
}
document.getElementById('monthlyLoad').addEventListener('click', loadMonthlyReport);
document.getElementById('monthlyExport').addEventListener('click', exportMonthlyZip);
