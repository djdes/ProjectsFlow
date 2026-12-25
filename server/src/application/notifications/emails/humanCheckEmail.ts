import type { EmailMessage } from '../EmailSender.js';

// The code that confirms the account owner (copy protection). No links on purpose.
export function renderHumanCheckEmail(to: string, code: string): EmailMessage {
  const lines = [
    'Мы заметили необычную активность в вашем аккаунте ProjectsFlow и просим подтвердить, что это вы.',
    `Код подтверждения: ${code}`,
    'Он действует 10 минут. Никому его не сообщайте.',
    'Если это были не вы, смените пароль.',
  ];
  return {
    to,
    subject: 'Код подтверждения ProjectsFlow',
    text: lines.join('\n\n'),
    html: `<!DOCTYPE html>
<html lang="ru">
<body style="margin:0;padding:24px;background:#f1f5f9;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
  <div style="max-width:420px;margin:0 auto;background:#ffffff;border-radius:12px;padding:28px 32px;">
    <p style="margin:0 0 12px;font-size:15px;line-height:1.5;">${lines[0]}</p>
    <p style="margin:16px 0;font-size:32px;font-weight:700;letter-spacing:6px;">${code}</p>
    <p style="margin:0;font-size:13px;line-height:1.5;color:#64748b;">${lines[2]} ${lines[3]}</p>
  </div>
</body>
</html>`,
  };
}
