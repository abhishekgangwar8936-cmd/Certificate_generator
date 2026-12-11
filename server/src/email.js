import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import nodemailer from 'nodemailer';

const DISPOSABLE_DOMAINS = new Set([
  '10minutemail.com',
  '10minutemail.net',
  'burnermail.io',
  'dispostable.com',
  'emailondeck.com',
  'fakeinbox.com',
  'getnada.com',
  'guerrillamail.com',
  'guerrillamail.org',
  'maildrop.cc',
  'mailinator.com',
  'mailnesia.com',
  'mintemail.com',
  'mohmal.com',
  'mytemp.email',
  'sharklasers.com',
  'temp-mail.org',
  'tempmail.com',
  'tempmailo.com',
  'throwawaymail.com',
  'trashmail.com',
  'yopmail.com',
]);

export function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

export function isEmailDeliveryConfigured() {
  return Boolean(
    process.env.EMAIL_WEBHOOK_URL ||
      process.env.BREVO_API_KEY ||
      process.env.RESEND_API_KEY ||
      (process.env.SMTP_USER && process.env.SMTP_PASS)
  );
}

export async function validateRealEmail(rawEmail) {
  const email = String(rawEmail || '').trim().toLowerCase();
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    throw new Error('Please enter a valid email address.');
  }

  const domain = email.split('@')[1];
  if (!domain || DISPOSABLE_DOMAINS.has(domain)) {
    throw new Error('Temporary or disposable email addresses are not allowed. Use a real email ID.');
  }

  if (process.env.SKIP_MX_CHECK === 'true') {
    return email;
  }

  try {
    const records = await Promise.race([
      dns.resolveMx(domain),
      new Promise((_, reject) => setTimeout(() => reject(new Error('DNS_TIMEOUT')), 4000)),
    ]);
    if (!Array.isArray(records) || records.length === 0) {
      throw new Error('This email domain cannot receive emails.');
    }
  } catch (err) {
    if (err.message === 'DNS_TIMEOUT') {
      // Allow DNS timeout to fall back cleanly; OTP verification still enforces real ownership
      return email;
    }
    throw new Error('Email domain does not exist or cannot receive emails. Please use a real email ID.');
  }

  return email;
}

async function sendMail({ to, subject, html, text }) {
  // 0. Gmail via Google Apps Script HTTPS Webhook (Port 443 — works on Render Free tier!)
  if (process.env.EMAIL_WEBHOOK_URL) {
    const res = await fetch(process.env.EMAIL_WEBHOOK_URL.trim(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        secret: process.env.EMAIL_WEBHOOK_SECRET || '',
        to,
        subject,
        text,
        html,
      }),
    });
    const bodyText = await res.text();
    if (!res.ok) {
      throw new Error(`Gmail webhook error (${res.status}): ${bodyText}`);
    }
    try {
      const parsed = JSON.parse(bodyText);
      if (parsed && parsed.ok === false) {
        throw new Error(parsed.error || 'Gmail webhook rejected request');
      }
    } catch (e) {
      if (e instanceof SyntaxError) {
        // Non-JSON 200 response from Apps Script redirect
      } else {
        throw e;
      }
    }
    return;
  }

  // 1. Brevo HTTP API (Port 443 HTTPS — works on Render Free tier, 300 emails/day free to any recipient)
  if (process.env.BREVO_API_KEY) {
    const senderEmail = (
      process.env.EMAIL_FROM ||
      process.env.SMTP_FROM ||
      process.env.SMTP_USER ||
      ''
    )
      .replace(/^.*<([^>]+)>$/, '$1')
      .trim();
    if (!senderEmail) {
      throw new Error('Set EMAIL_FROM (or SMTP_USER) to your verified Brevo sender email.');
    }

    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': process.env.BREVO_API_KEY.trim(),
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        sender: { name: 'Certify', email: senderEmail },
        to: [{ email: to }],
        subject,
        htmlContent: html,
        textContent: text,
      }),
    });
    if (!res.ok) {
      const errBody = await res.text();
      throw new Error(`Brevo email error: ${errBody}`);
    }
    return;
  }

  // 2. Resend HTTP API (Port 443 HTTPS)
  if (process.env.RESEND_API_KEY) {
    const from = process.env.EMAIL_FROM || process.env.SMTP_FROM || 'Certify <onboarding@resend.dev>';
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ from, to: [to], subject, html, text }),
    });
    if (!res.ok) {
      const errBody = await res.text();
      throw new Error(`Email delivery failed: ${errBody}`);
    }
    return;
  }

  // 3. Direct SMTP (note: Render Free tier blocks outbound ports 25/465/587)
  if (process.env.SMTP_USER && process.env.SMTP_PASS) {
    const user = process.env.SMTP_USER.trim();
    const host =
      process.env.SMTP_HOST ||
      (user.toLowerCase().endsWith('@gmail.com') ? 'smtp.gmail.com' : '');
    if (!host) {
      throw new Error('SMTP_HOST is required for non-Gmail SMTP accounts.');
    }
    const port = Number(process.env.SMTP_PORT || 465);
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      connectionTimeout: 8000,
      greetingTimeout: 8000,
      socketTimeout: 10000,
      auth: {
        user,
        pass: process.env.SMTP_PASS,
      },
    });
    const from = process.env.SMTP_FROM || process.env.EMAIL_FROM || `Certify <${user}>`;
    try {
      await transporter.sendMail({ from, to, subject, html, text });
    } catch (err) {
      if (err?.code === 'ETIMEDOUT' || /timeout/i.test(err?.message || '')) {
        throw new Error(
          'SMTP connection timed out (Render Free tier blocks SMTP ports 465/587). Use free BREVO_API_KEY (HTTPS) instead.'
        );
      }
      throw err;
    }
    return;
  }

  if (process.env.NODE_ENV !== 'production') {
    console.log(`\n[DEV EMAIL PREVIEW]\nTo: ${to}\nSubject: ${subject}\n${text}\n`);
    return;
  }

  throw new Error(
    'Email verification is not configured on the server yet. Set SMTP_USER & SMTP_PASS (or RESEND_API_KEY) in Environment Variables.'
  );
}

export async function sendVerificationEmail({ to, username, otp, verifyLink }) {
  const subject = `${otp} is your Certify email verification code`;
  const text = `Hi ${username},\n\nUse this OTP code to verify your email address for Certify:\n\nOTP Code: ${otp}\n\nOr click this verification link:\n${verifyLink}\n\nThis code expires in 15 minutes.`;
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; border: 1px solid #e1e5ea; border-radius: 16px; background: #ffffff;">
      <h2 style="margin: 0 0 8px; color: #1f1f1f;">Verify your email for Certify</h2>
      <p style="margin: 0 0 18px; color: #5f6368; font-size: 14px;">Hi <strong>${username}</strong>, enter the OTP code below or click the verification button to confirm your real email address.</p>
      <div style="background: #f8fafd; border: 1px solid #dadce0; border-radius: 12px; padding: 16px; text-align: center; margin-bottom: 18px;">
        <div style="font-size: 11px; color: #5f6368; text-transform: uppercase; letter-spacing: 1px;">Verification OTP</div>
        <div style="font-size: 28px; font-weight: 700; letter-spacing: 6px; color: #1a73e8; margin-top: 4px;">${otp}</div>
      </div>
      <div style="text-align: center; margin-bottom: 18px;">
        <a href="${verifyLink}" style="display: inline-block; background: #1a73e8; color: #ffffff; text-decoration: none; font-weight: 600; font-size: 14px; padding: 12px 24px; border-radius: 999px;">Verify Email Address</a>
      </div>
      <p style="margin: 0; color: #80868b; font-size: 12px;">After verifying your email, the site owner must approve your account before you can sign in. Expires in 15 minutes.</p>
    </div>
  `;
  await sendMail({ to, subject, html, text });
}

export async function sendApprovalEmail({ to, username, loginUrl }) {
  if (!to || !isEmailDeliveryConfigured()) return;
  const subject = 'Your Certify account has been approved';
  const text = `Hi ${username},\n\nYour Certify account has been approved by the owner. You can now sign in at:\n${loginUrl}\n`;
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; border: 1px solid #e1e5ea; border-radius: 16px; background: #ffffff;">
      <h2 style="margin: 0 0 8px; color: #137333;">Account Approved</h2>
      <p style="margin: 0 0 18px; color: #5f6368; font-size: 14px;">Hi <strong>${username}</strong>, your Certify account has been approved by the owner. You can now sign in.</p>
      <a href="${loginUrl}" style="display: inline-block; background: #1a73e8; color: #ffffff; text-decoration: none; font-weight: 600; font-size: 14px; padding: 12px 24px; border-radius: 999px;">Sign In to Certify</a>
    </div>
  `;
  await sendMail({ to, subject, html, text }).catch(() => {});
}
