/** Rekap bulanan; hari yang belum selesai tidak dinyatakan tidak masuk. */
export function classifyMonthlyDay({ date, today, workingDay, attendance, leaveType }) {
  const checkIn = attendance?.check_in_time || null;
  const checkOut = attendance?.check_out_time || null;
  if (date > today) return 'FUTURE';
  if (checkIn && checkOut) return 'PRESENT';
  if (!checkIn && !checkOut && !workingDay) return 'OFF';
  if (!checkIn && !checkOut && ['IZIN', 'SAKIT', 'CUTI'].includes(leaveType)) return leaveType;
  if (date === today) return 'PENDING';
  return 'ABSENT';
}

export function calculateDuration(checkIn, checkOut) {
  const parse = value => {
    const match = String(value || '').match(/^(\d{2}):(\d{2})(?::(\d{2}))?$/);
    if (!match) return null;
    const hours = Number(match[1]), minutes = Number(match[2]), seconds = Number(match[3] || 0);
    if (hours > 23 || minutes > 59 || seconds > 59) return null;
    return hours * 3600 + minutes * 60 + seconds;
  };
  const start = parse(checkIn), end = parse(checkOut);
  if (start === null || end === null || end < start) return null;
  const minutes = Math.floor((end - start) / 60);
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}
