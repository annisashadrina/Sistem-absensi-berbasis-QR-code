import express from 'express';
import { login, logout, AuthError, INVALID_CREDENTIALS_MESSAGE } from '../services/authService.js';
import {
  loginRateLimit,
  recordLoginFailure,
  resetLoginFailures
} from '../middlewares/rateLimiter.js';
import { requireAuth } from '../middlewares/authMiddleware.js';
import config from '../config.js';

const router = express.Router();

router.post('/login', loginRateLimit, async (req, res) => {
  try {
    const { identifier, password } = req.body ?? {};

    if (!identifier || !password) {
      return res.status(400).json({
        success: false,
        message: 'NIK / Email dan kata sandi wajib diisi.'
      });
    }

    // Tolak tipe data aneh (objek/array) dan input berukuran berlebihan
    if (
      typeof identifier !== 'string' ||
      typeof password !== 'string' ||
      identifier.length > 150 ||
      password.length > 128
    ) {
      recordLoginFailure(req);
      return res.status(401).json({
        success: false,
        message: INVALID_CREDENTIALS_MESSAGE
      });
    }

    const clientInfo = {
      ip: req.ip,
      userAgent: req.headers['user-agent']
    };

    const { employee, rawSessionToken, expiresAt } = await login(
      identifier.trim(),
      password,
      clientInfo
    );

    resetLoginFailures(req);

    // Set secure persistent cookie
    res.cookie('absensi_session', rawSessionToken, {
      httpOnly: true,
      secure: config.nodeEnv === 'production',
      sameSite: 'lax',
      expires: expiresAt
    });

    return res.json({
      success: true,
      message: 'Login berhasil.',
      user: employee
    });
  } catch (err) {
    if (err instanceof AuthError) {
      // Hanya kegagalan kredensial yang dihitung sebagai percobaan gagal
      if (err.message === INVALID_CREDENTIALS_MESSAGE) {
        recordLoginFailure(req);
      }
      return res.status(401).json({
        success: false,
        message: err.message
      });
    }

    // Error tak terduga (DB, bug): jangan bocorkan detail ke klien
    console.error('[LOGIN_ERROR]', err);
    return res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan pada server. Silakan coba lagi.'
    });
  }
});

router.post('/logout', async (req, res) => {
  try {
    const token = req.cookies?.absensi_session;
    const clientInfo = {
      ip: req.ip,
      userAgent: req.headers['user-agent']
    };
    if (token) {
      await logout(token, clientInfo);
    }
    res.clearCookie('absensi_session');
    return res.json({
      success: true,
      message: 'Logout berhasil.'
    });
  } catch (err) {
    res.clearCookie('absensi_session');
    return res.json({
      success: true,
      message: 'Sesi dibersihkan.'
    });
  }
});

router.get('/me', (req, res) => {
  if (!req.user) {
    return res.status(401).json({
      success: false,
      authenticated: false,
      user: null
    });
  }

  return res.json({
    success: true,
    authenticated: true,
    user: req.user
  });
});

export default router;
