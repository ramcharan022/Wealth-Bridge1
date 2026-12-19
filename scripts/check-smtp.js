require('dotenv').config();
const nodemailer = require('nodemailer');

async function main() {
  const required = ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FROM'];
  const missing = required.filter(key => !process.env[key]?.trim());
  if (process.env.EMAIL_ENABLED !== 'true' || missing.length) {
    console.error('Enable EMAIL_ENABLED=true and configure SMTP. Missing: ' + (missing.join(', ') || 'none'));
    process.exitCode = 1;
    return;
  }
  const port = Number(process.env.SMTP_PORT || 587);
  if (![465, 587].includes(port)) {
    console.error('Use SMTP_PORT=587 or 465 for this diagnostic.');
    process.exitCode = 1;
    return;
  }
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST, port, secure: port === 465,
    requireTLS: port !== 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD },
    connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 10000
  });
  try {
    await transport.verify();
    console.log('SMTP connection and authentication successful.');
    console.log('No email was sent. Test actual OTP delivery in WealthBridge next.');
  } catch (error) {
    const hints = {
      EAUTH: 'Check Gmail address, two-step verification and Google App Password.',
      ECONNECTION: 'Check internet connectivity, SMTP host and firewall.',
      ETIMEDOUT: 'Check network or firewall restrictions on SMTP.',
      ESOCKET: 'Check SMTP port and TLS connectivity.',
      EDNS: 'Check SMTP hostname and DNS.'
    };
    const code = Object.hasOwn(hints, error.code) ? error.code : 'SMTP_ERROR';
    console.error('SMTP verification failed: ' + code);
    console.error(hints[code] || 'Check SMTP configuration and provider restrictions.');
    process.exitCode = 1;
  } finally {
    transport.close();
  }
}
main().catch(() => { console.error('SMTP diagnostic could not complete.'); process.exitCode = 1; });
