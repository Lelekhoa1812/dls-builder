import "server-only";
import nodemailer from "nodemailer";

export function mailReady() {
  const e = process.env;
  return !!(e.SMTP_HOST && e.SMTP_PORT && e.SMTP_USER && e.SMTP_PASSWORD && e.SITE_RESET_EMAIL);
}

export async function sendCode(code: string) {
  const e = process.env;
  const port = Number(e.SMTP_PORT);
  const transport = nodemailer.createTransport({ host: e.SMTP_HOST, port, secure: port === 465, requireTLS: port !== 465, auth: { user: e.SMTP_USER, pass: e.SMTP_PASSWORD!.replace(/\s/g, "") }, tls: { minVersion: "TLSv1.2" }, connectionTimeout: 15_000, socketTimeout: 20_000 });
  const note = "It works for 30 minutes. Once used it becomes your passcode and other devices are signed out. Your current passcode keeps working until then. If you did not ask for this, ignore the message.";
  await transport.sendMail({
    from: `DLS Builder <${e.SMTP_USER}>`,
    to: e.SITE_RESET_EMAIL,
    subject: "Your DLS Builder login code",
    text: `Your new DLS Builder login code:\n\n${code}\n\n${note}`,
    html: `<p>Your new DLS Builder login code. Select it to copy:</p><p style="font:700 32px/1.4 ui-monospace,Menlo,Consolas,monospace;letter-spacing:6px;background:#f1f5ee;border:1px solid #cfd8cb;border-radius:10px;padding:14px 20px;display:inline-block;user-select:all;-webkit-user-select:all">${code}</p><p>${note}</p>`,
  });
}
