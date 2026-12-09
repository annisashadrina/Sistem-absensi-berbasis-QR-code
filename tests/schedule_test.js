import assert from 'node:assert/strict';
import config from '../src/config.js';
import { determineQrType } from '../src/services/qrService.js';
import { getCheckInStatus } from '../src/services/attendanceService.js';

config.timezone = 'Asia/Jakarta';
config.checkInEnd = '07:30:00';
config.checkOutStart = '15:00:00';
config.checkInLimit = '07:00:00';
const at = time => new Date(`2026-12-07T${time}+07:00`);
assert.equal(determineQrType(at('07:00:00')), 'CHECK_IN');
assert.equal(determineQrType(at('07:29:59')), 'CHECK_IN');
assert.equal(determineQrType(at('07:30:00')), null);
assert.equal(determineQrType(at('14:59:59')), null);
assert.equal(determineQrType(at('15:00:00')), 'CHECK_OUT');
assert.equal(getCheckInStatus('07:00:00'), 'ON_TIME');
assert.equal(getCheckInStatus('07:00:01'), 'LATE');
console.log('PASS: batas QR masuk 07.30 dan QR pulang 15.00 WIB');
