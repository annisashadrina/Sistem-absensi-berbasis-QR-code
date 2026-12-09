import config from '../config.js';

export function validateAttendanceLocation(location, now = Date.now()) {
  const { schoolLatitude: lat0, schoolLongitude: lon0, attendanceRadiusMeters: radius } = config;
  if (![lat0, lon0, radius].every(Number.isFinite) || Math.abs(lat0) > 90 || Math.abs(lon0) > 180 || radius <= 0) {
    return { valid: false, message: 'Konfigurasi lokasi sekolah tidak valid. Hubungi administrator.' };
  }
  const { latitude, longitude, accuracy, timestamp } = location || {};
  if (![latitude, longitude, accuracy, timestamp].every(Number.isFinite) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180 || accuracy < 0) {
    return { valid: false, message: 'Lokasi tidak tersedia atau tidak valid. Aktifkan lokasi perangkat dan coba lagi.' };
  }
  if (timestamp < now - 60000 || timestamp > now + 10000) {
    return { valid: false, message: 'Lokasi sudah kedaluwarsa. Perbarui lokasi dan scan QR terbaru.' };
  }
  if (accuracy > 100) {
    return { valid: false, message: 'Akurasi lokasi kurang baik. Aktifkan GPS akurasi tinggi dan coba di area terbuka.' };
  }
  const rad = degrees => degrees * Math.PI / 180;
  const dLat = rad(latitude - lat0);
  const dLon = rad(longitude - lon0);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat0)) * Math.cos(rad(latitude)) * Math.sin(dLon / 2) ** 2;
  const distance = 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  if (distance > radius) {
    return { valid: false, message: `Anda berada di luar radius presensi ${radius} meter dari sekolah.` };
  }
  return { valid: true, distance };
}

export function requireAttendanceLocation(req, res, next) {
  const result = validateAttendanceLocation(req.body?.location);
  if (!result.valid) return res.status(403).json({ success: false, message: result.message });
  return next();
}
