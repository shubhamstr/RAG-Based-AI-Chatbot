import { Router, Request, Response, NextFunction } from 'express';
import {
  verifyPassword,
  createSessionToken,
  DEFAULT_SESSION_DURATION_MS,
} from '../middleware/auth.middleware';
import { config } from '../config';

const router = Router();

// In-memory rate limiter for login attempts
interface RateLimitRecord {
  attempts: number;
  resetAt: number;
}

const loginRateLimits = new Map<string, RateLimitRecord>();
const MAX_ATTEMPTS = 5;
const WINDOW_MS = 5 * 60 * 1000; // 5 minutes

/**
 * Clean up old expired rate limit records periodically
 */
setInterval(() => {
  const now = Date.now();
  for (const [ip, record] of loginRateLimits.entries()) {
    if (now > record.resetAt) {
      loginRateLimits.delete(ip);
    }
  }
}, WINDOW_MS);

/**
 * Middleware to protect login against brute force attacks.
 */
const loginRateLimiter = (req: Request, res: Response, next: NextFunction) => {
  const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const record = loginRateLimits.get(clientIp);

  if (record) {
    if (now > record.resetAt) {
      // Window expired, reset counter
      loginRateLimits.delete(clientIp);
    } else if (record.attempts >= MAX_ATTEMPTS) {
      const waitSeconds = Math.ceil((record.resetAt - now) / 1000);
      return res.status(429).json({
        success: false,
        error: `Too many failed attempts. Please wait ${waitSeconds} seconds before trying again.`,
      });
    }
  }

  return next();
};

const recordFailedAttempt = (clientIp: string) => {
  const now = Date.now();
  const record = loginRateLimits.get(clientIp);

  if (!record || now > record.resetAt) {
    loginRateLimits.set(clientIp, { attempts: 1, resetAt: now + WINDOW_MS });
  } else {
    record.attempts += 1;
  }
};

const clearFailedAttempts = (clientIp: string) => {
  loginRateLimits.delete(clientIp);
};

/**
 * POST /api/auth/login
 * Body: { password: string }
 */
router.post('/login', loginRateLimiter, (req: Request, res: Response) => {
  const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
  const { password } = req.body;

  if (!config.auth.enabled) {
    return res.json({ success: true, message: 'Authentication is disabled' });
  }

  if (typeof password !== 'string' || !verifyPassword(password)) {
    recordFailedAttempt(clientIp);
    const record = loginRateLimits.get(clientIp);
    const remaining = Math.max(0, MAX_ATTEMPTS - (record?.attempts || 1));

    return res.status(401).json({
      success: false,
      error: remaining > 0
        ? `Invalid password. ${remaining} attempt(s) remaining.`
        : 'Too many failed attempts. Please wait 5 minutes.',
    });
  }

  // Password correct: clear any failed attempts
  clearFailedAttempts(clientIp);

  // Issue new expirable, signed session token
  const token = createSessionToken();
  const maxAgeSeconds = Math.floor(DEFAULT_SESSION_DURATION_MS / 1000);

  const isProd = process.env.NODE_ENV === 'production';
  const cookieOptions = [
    `rag_session=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
    ...(isProd && req.secure ? ['Secure'] : []),
  ].join('; ');

  res.setHeader('Set-Cookie', cookieOptions);
  return res.json({ success: true, message: 'Authenticated successfully' });
});

/**
 * POST /api/auth/logout
 */
router.post('/logout', (req: Request, res: Response) => {
  res.setHeader('Set-Cookie', 'rag_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
  return res.json({ success: true, message: 'Logged out successfully' });
});

export default router;
