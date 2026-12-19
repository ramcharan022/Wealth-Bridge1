const crypto = require('crypto');
const nodemailer = require('nodemailer');

function digest(applicationId, requestId, code) {
  const key = process.env.APPLICATION_OTP_SECRET || process.env.JWT_SECRET;
  if (!key || key.length < 32) throw new Error('Application OTP secret is not configured.');
  return crypto.createHmac('sha256', key)
    .update(JSON.stringify(['application-consent-v1', String(applicationId), requestId, code]))
    .digest('hex');
}

function generate(applicationId, requestId) {
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  return { code, digest: digest(applicationId, requestId, code) };
}

async function deliver(email, code, purpose = 'application') {
  if (process.env.EMAIL_ENABLED !== 'true') throw new Error('Verification email is disabled.');
  const message = {
    subject: purpose === 'login' ? 'WealthBridge login verification code' : purpose === 'account' ? 'WealthBridge email verification code' : 'WealthBridge application confirmation code',
    text: purpose === 'login' ? 'Your WealthBridge login code is ' + code + '. It expires in five minutes. Never share this code. If you did not request it, ignore this email.' : purpose === 'account' ? 'Your account email verification code is ' + code + '. It expires in five minutes. Never share this code.' : 'Your application confirmation code is ' + code + '. It expires in five minutes. Only enter it in WealthBridge if you agree to the application terms. Never share this code with an administrator or anyone else.'
  };
  if (process.env.EMAIL_PROVIDER === 'gmail') {
    const { GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN, GMAIL_SENDER_EMAIL } = process.env;
    if (![GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN, GMAIL_SENDER_EMAIL].every(Boolean)) throw new Error('Gmail API is not configured.');
    const validEmail = value => /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(value) && !/[\r\n]/.test(value);
    if (!validEmail(email) || !validEmail(GMAIL_SENDER_EMAIL)) throw new Error('Invalid verification email address.');
    const token = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      body: new URLSearchParams({ client_id: GMAIL_CLIENT_ID, client_secret: GMAIL_CLIENT_SECRET, refresh_token: GMAIL_REFRESH_TOKEN, grant_type: 'refresh_token' }),
      signal: AbortSignal.timeout(10000)
    });
    if (!token.ok) {
      console.warn('Gmail OAuth refresh failed: HTTP ' + token.status);
      throw new Error('Verification email delivery failed.');
    }
    const { access_token } = await token.json();
    if (!access_token) throw new Error('Gmail OAuth token unavailable.');
    const raw = Buffer.from([
      'From: WealthBridge <' + GMAIL_SENDER_EMAIL + '>',
      'To: ' + email,
      'Subject: ' + message.subject,
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=UTF-8',
      '', message.text
    ].join('\r\n')).toString('base64url');
    const response = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + access_token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ raw }),
      signal: AbortSignal.timeout(10000)
    });
    if (!response.ok) {
      console.warn('Gmail verification delivery failed: HTTP ' + response.status);
      throw new Error('Verification email delivery failed.');
    }
    return;
  }
  if (process.env.EMAIL_PROVIDER === 'brevo') {
    const key = process.env.BREVO_API_KEY;
    const sender = process.env.BREVO_SENDER_EMAIL;
    if (!key || !sender) throw new Error('Brevo email is not configured.');
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': key, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ sender: { name: 'WealthBridge', email: sender }, to: [{ email }], subject: message.subject, textContent: message.text }),
      signal: AbortSignal.timeout(10000)
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      const providerCode = typeof body.code === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(body.code) ? body.code : 'unknown';
      const detail = typeof body.message === 'string' ? body.message.toLowerCase() : '';
      const reason = /ip address|ip not|unauthorized ip/.test(detail) ? 'ip restriction' : /permission|scope|access rights/.test(detail) ? 'key permissions' : /sender|domain/.test(detail) ? 'sender configuration' : /activat|suspend|account|transactional/.test(detail) ? 'account or transactional activation' : 'unspecified';
      console.warn('Brevo verification delivery failed: HTTP ' + response.status + '; code=' + providerCode + '; reason=' + reason);
      throw new Error('Verification email delivery failed.');
    }
    return;
  }
  if (!['SMTP_HOST', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FROM'].every(key => process.env[key])) {
    throw new Error('SMTP verification email is not configured.');
  }
  const port = Number(process.env.SMTP_PORT || 587);
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST, port, secure: port === 465, requireTLS: port !== 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD },
    connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 10000
  });
  await transport.sendMail({ from: process.env.SMTP_FROM, to: email, ...message });
}

module.exports = { generate, digest, deliver };
