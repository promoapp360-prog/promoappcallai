import nodemailer, { type Transporter } from "nodemailer";
import { config } from "./config.js";

let transport: Transporter | null = null;

function getTransport(): Transporter | null {
  if (!config.smtp.host || !config.smtp.user || !config.smtp.pass) return null;
  transport ??= nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.port === 465,
    auth: { user: config.smtp.user, pass: config.smtp.pass },
  });
  return transport;
}

/** Avvisa il titolare via email. Se l'SMTP non è configurato l'avviso resta visibile nel pannello. */
export async function notifyOwner(to: string, subject: string, lines: string[]): Promise<boolean> {
  const t = getTransport();
  if (!t || !to) return false;
  const link = config.publicUrl ? `\n\nApri il pannello: ${config.publicUrl}/admin` : "";
  try {
    await t.sendMail({
      from: config.smtp.from,
      to,
      subject: `[PromoApp] ${subject}`,
      text: `${lines.join("\n")}${link}\n\n— PromoApp`,
    });
    return true;
  } catch (error) {
    console.error("[notify] email non inviata:", String(error).slice(0, 200));
    return false;
  }
}
