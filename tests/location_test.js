import assert from 'node:assert/strict';
import { validateAttendanceLocation } from '../src/middlewares/attendanceLocation.js';

const now = Date.now();
const inside = { latitude: -7.3554, longitude: 112.756, accuracy: 10, timestamp: now };
assert.equal(validateAttendanceLocation(inside, now).valid, true);
assert.equal(validateAttendanceLocation({ ...inside, latitude: -7.353, accuracy: 10 }, now).valid, false);
assert.equal(validateAttendanceLocation({ ...inside, timestamp: now - 61000 }, now).valid, false);
assert.equal(validateAttendanceLocation({ ...inside, timestamp: now + 11000 }, now).valid, false);
assert.equal(validateAttendanceLocation({ ...inside, accuracy: 101 }, now).valid, false);
assert.equal(validateAttendanceLocation({ ...inside, latitude: '0' }, now).valid, false);
assert.equal(validateAttendanceLocation(null, now).valid, false);
console.log('PASS: lokasi sekolah, luar radius, waktu, akurasi dan data tidak valid');
