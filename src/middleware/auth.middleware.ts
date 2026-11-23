import { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { config } from '../config';

// 30 days in milliseconds
export const DEFAULT_SESSION_DURATION_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Safely extracts a single cookie by name without allocating maps
 * or throwing unhandled errors on malformed URI percent-encodings.
 */
export const getCookie = (req: Request, name: string): string | undefined => {
  const cookieHeader = req.headers?.cookie;
  if (!cookieHeader) return undefined;

  const match = cookieHeader.match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`));
  if (!match) return undefined;

  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1]; // Graceful fallback if decodeURIComponent throws
  }
};

/**
 * Timing-safe password verification.
 */
export const verifyPassword = (inputPassword: string): boolean => {
  if (!config.auth.password) return true;
  const inputBuffer = Buffer.from(inputPassword);
  const expectedBuffer = Buffer.from(config.auth.password);
  if (inputBuffer.length !== expectedBuffer.length) {
    return false;
  }
  return crypto.timingSafeEqual(inputBuffer, expectedBuffer);
};

/**
 * Creates an expirable, cryptographically signed session token.
 * Token format: <base64url(payload)>.<base64url(hmac_signature)>
 */
export const createSessionToken = (durationMs = DEFAULT_SESSION_DURATION_MS): string => {
  if (!config.auth.password) return '';

  const payload = Buffer.from(
    JSON.stringify({ exp: Date.now() + durationMs })
  ).toString('base64url');

  const signature = crypto
    .createHmac('sha256', config.auth.password + '-auth-secret')
    .update(payload)
    .digest('base64url');

  return `${payload}.${signature}`;
};

/**
 * Validates a signed session token, checking signature and expiration.
 */
export const verifySessionToken = (token?: string): boolean => {
  if (!token || !config.auth.password) return false;

  const parts = token.split('.');
  if (parts.length !== 2) return false;

  const [payloadBase64, providedSig] = parts;

  // Re-compute expected signature
  const expectedSig = crypto
    .createHmac('sha256', config.auth.password + '-auth-secret')
    .update(payloadBase64)
    .digest('base64url');

  const providedSigBuffer = Buffer.from(providedSig);
  const expectedSigBuffer = Buffer.from(expectedSig);

  if (
    providedSigBuffer.length !== expectedSigBuffer.length ||
    !crypto.timingSafeEqual(providedSigBuffer, expectedSigBuffer)
  ) {
    return false;
  }

  // Check expiration timestamp
  try {
    const payload = JSON.parse(Buffer.from(payloadBase64, 'base64url').toString('utf8'));
    if (typeof payload.exp !== 'number' || Date.now() > payload.exp) {
      return false; // Expired
    }
    return true;
  } catch {
    return false;
  }
};

/**
 * Check if the request is authenticated (via session cookie or Bearer header).
 * Caches the result on `(req as any)._isAuthenticated` to avoid duplicate work.
 */
export const isAuthenticated = (req: Request): boolean => {
  if (!config.auth.enabled) {
    return true;
  }

  const cached = (req as any)._isAuthenticated;
  if (typeof cached === 'boolean') {
    return cached;
  }

  let authenticated = false;

  // 1. Check signed cookie
  const sessionToken = getCookie(req, 'rag_session');
  if (sessionToken && verifySessionToken(sessionToken)) {
    authenticated = true;
  }

  // 2. Check Bearer token (supports direct API/cURL usage with raw password or token)
  if (!authenticated) {
    const authHeader = req.headers?.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const bearer = authHeader.substring(7).trim();
      if (verifyPassword(bearer) || verifySessionToken(bearer)) {
        authenticated = true;
      }
    }
  }

  (req as any)._isAuthenticated = authenticated;
  return authenticated;
};

/**
 * Main authentication guard middleware.
 */
export const authGuard = (req: Request, res: Response, next: NextFunction) => {
  // If authentication is disabled, pass through
  if (!config.auth.enabled) {
    return next();
  }

  // Whitelisted public routes
  const publicPaths = [
    '/login',
    '/api/auth/login',
    '/api/auth/logout',
    '/logout',
    '/api/health',
    '/js/theme.js',
    '/favicon.ico',
  ];

  if (publicPaths.includes(req.path)) {
    // If user is already authenticated and visits /login, redirect directly to /
    if (req.path === '/login' && isAuthenticated(req)) {
      return res.redirect('/');
    }
    return next();
  }

  // Verify authentication
  if (isAuthenticated(req)) {
    return next();
  }

  // If unauthenticated API call: return JSON 401
  if (req.path.startsWith('/api/')) {
    return res.status(401).json({
      error: 'Unauthorized',
      message: 'Access password required to access this endpoint.',
    });
  }

  // If unauthenticated browser navigation: redirect to /login
  const redirectTarget = req.originalUrl && req.originalUrl !== '/' ? req.originalUrl : '';
  const loginUrl = redirectTarget ? `/login?redirect=${encodeURIComponent(redirectTarget)}` : '/login';
  return res.redirect(loginUrl);
};
