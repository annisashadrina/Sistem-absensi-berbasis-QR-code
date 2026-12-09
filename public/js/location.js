let cachedAttendanceLocation = null;

async function getAttendanceLocation() {
  if (!window.isSecureContext || !navigator.geolocation) {
    throw new Error('Lokasi memerlukan HTTPS dan perangkat yang mendukung GPS.');
  }
  if (cachedAttendanceLocation && Date.now() - cachedAttendanceLocation.timestamp < 20000) {
    return cachedAttendanceLocation;
  }
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(position => {
      cachedAttendanceLocation = {
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracy: position.coords.accuracy,
        timestamp: position.timestamp
      };
      resolve(cachedAttendanceLocation);
    }, error => {
      const messages = {
        1: 'Izin lokasi ditolak. Izinkan lokasi di pengaturan browser dan perangkat.',
        2: 'Lokasi tidak tersedia. Aktifkan GPS dan coba lagi.',
        3: 'Pencarian lokasi terlalu lama. Coba lagi di area terbuka.'
      };
      reject(new Error(messages[error.code] || 'Lokasi tidak dapat diperoleh.'));
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
  });
}
