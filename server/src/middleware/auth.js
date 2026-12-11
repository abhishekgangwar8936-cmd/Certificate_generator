import { SESSION_COOKIE_NAME } from '../config.js';
import { verifySessionToken } from '../crypto.js';

export function requireAdmin(req, res, next) {
  const cookieToken = req.cookies?.[SESSION_COOKIE_NAME];
  const authHeader = req.headers.authorization;
  const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;
  const token = cookieToken || bearerToken;

  const session = verifySessionToken(token);
  if (!session) {
    return res.status(401).json({ error: 'Unauthorized: Admin authentication required' });
  }
  req.admin = session;
  next();
}

export function requireOwner(req, res, next) {
  requireAdmin(req, res, () => {
    if ((req.admin?.role || 'owner') !== 'owner') {
      return res.status(403).json({ error: 'Only the site owner can perform this action' });
    }
    next();
  });
}
