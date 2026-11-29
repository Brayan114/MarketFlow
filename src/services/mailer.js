const nodemailer = require('nodemailer');

async function sendEmailAlert(db, { recipientEmail, subject, body }) {
  const host = process.env.SMTP_HOST || 'smtp.gmail.com';
  const port = Number(process.env.SMTP_PORT || 465);
  const user = process.env.SMTP_USER || '';
  const pass = process.env.SMTP_PASS || '';
  const from = process.env.SMTP_FROM || user || 'MarketFlow Alerts <noreply@marketflow.local>';

  let status = 'logged_offline';
  let errorMessage = '';

  if (user && pass) {
    try {
      const transporter = nodemailer.createTransport({
        host,
        port,
        secure: port === 465,
        auth: { user, pass }
      });
      await transporter.sendMail({
        from,
        to: recipientEmail,
        subject,
        text: body
      });
      status = 'sent';
    } catch (err) {
      status = 'failed';
      errorMessage = err.message || 'SMTP send failed';
    }
  } else {
    errorMessage = 'SMTP_USER / SMTP_PASS not configured; alert saved to local log.';
  }

  const info = db.prepare(`
    INSERT INTO email_alerts (recipient_email, subject, body, status, error_message)
    VALUES (?, ?, ?, ?, ?)
  `).run(recipientEmail, subject, body, status, errorMessage);

  const alert = db.prepare('SELECT * FROM email_alerts WHERE id = ?').get(Number(info.lastInsertRowid));
  return alert;
}

module.exports = { sendEmailAlert };
