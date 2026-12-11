export async function verifyTurnstileIfEnabled(req, res, next) {
  // Reject obvious automated form bots filling hidden honeypot fields
  if (req.body && typeof req.body === 'object' && req.body._hp) {
    return res.status(400).json({ error: 'Bot submission rejected' });
  }

  const secret = (process.env.TURNSTILE_SECRET_KEY || '').trim();
  if (!secret) {
    return next();
  }

  const token =
    req.get('X-Turnstile-Token') ||
    req.body?.turnstileToken ||
    req.query?.turnstileToken ||
    '';

  if (!token) {
    return res.status(403).json({
      error: 'Please complete the human verification check.',
      requireTurnstile: true,
    });
  }

  try {
    const form = new URLSearchParams();
    form.set('secret', secret);
    form.set('response', String(token));
    if (req.ip) form.set('remoteip', req.ip);

    const verifyRes = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: form,
    });
    const data = await verifyRes.json();
    if (!data?.success) {
      return res.status(403).json({
        error: 'Human verification failed. Please retry.',
        requireTurnstile: true,
      });
    }
    next();
  } catch {
    return res.status(503).json({ error: 'Verification service temporarily unavailable.' });
  }
}
