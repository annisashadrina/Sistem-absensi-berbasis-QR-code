// Run only against an isolated database; this test creates its own fixture data.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { getDb } from '../db/index.js';
import config from '../src/config.js';
import { getCurrentQr, validateQrToken } from '../src/services/qrService.js';
import { processCheckIn, processCheckOut } from '../src/services/attendanceService.js';

const db = await getDb();
try {
  config.checkInEnd = '23:59:59';
  await db.exec(fs.readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8'));
  const ids = [];
  for (let i = 0; i < 3; i++) {
    const result = await db.query(
      'INSERT INTO employees (employee_number, name, email, password_hash) VALUES ($1, $2, $3, $4) RETURNING id',
      [`SHARED${i}`, `Test ${i}`, `shared${i}@test.invalid`, 'test'],
    );
    ids.push(result.rows[0].id);
  }

  const qr = await getCurrentQr('CHECK_IN');
  const scans = await Promise.all(ids.map(id => processCheckIn(id, qr.token)));
  assert.equal(scans.filter(result => result.success).length, ids.length);
  await assert.rejects(() => processCheckIn(ids[0], qr.token), /sudah melakukan absensi/i);
  assert.equal((await validateQrToken(qr.token, 'CHECK_OUT')).valid, false);
  assert.equal((await validateQrToken('invalid', 'CHECK_IN')).valid, false);

  const expired = crypto.randomBytes(24).toString('hex');
  await db.query(
    "INSERT INTO qr_tokens (token_hash, token_plain, type, expires_at, status) VALUES ($1, $2, 'CHECK_IN', $3, 'ACTIVE')",
    [crypto.createHash('sha256').update(expired).digest('hex'), expired, new Date(Date.now() - 10000).toISOString()],
  );
  assert.equal((await validateQrToken(expired, 'CHECK_IN')).valid, false);

  config.checkOutStart = '00:00:00';
  const checkoutQr = await getCurrentQr('CHECK_OUT');
  const checkouts = await Promise.all(ids.map(id => processCheckOut(id, checkoutQr.token)));
  assert.equal(checkouts.filter(result => result.success).length, ids.length);
  await assert.rejects(() => processCheckOut(ids[0], checkoutQr.token), /sudah melakukan absensi/i);
  console.log('PASS: QR bersama untuk check-in dan check-out, duplikasi, jenis, token palsu dan kedaluwarsa');
} finally {
  await db.close();
}
