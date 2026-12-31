/**
 * Рассылки пользователям (поздравления, новости).
 *
 * Содержимое письма зашито в buildNewYearEmail(): под каждое событие меняем
 * тексты и CAMPAIGN — по CAMPAIGN журнал newsletter_log не даёт отправить
 * письмо одному человеку дважды. Рассылка идёт в фоне, с паузой между
 * письмами (лимит Resend — 2 запроса в секунду).
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { getDb } from "../queries/connection";
import { newsletterLog, users } from "@db/schema";
import { env } from "./env";
import { sendEmail } from "./email";

export const CAMPAIGN = "ny2027";
export const SUBJECT = "С Новым годом и Рождеством! 🎄 Ай, настойка!";
const SITE_URL = (process.env.SITE_URL || "https://ai-nastoika.ru").replace(/\/+$/, "");
const REPLY_TO = "ai-nastoika@mail.ru";
const PAUSE_MS = 700;

/* ─── Отписка: ссылка подписана HMAC, поэтому чужой id подставить нельзя ─── */
export function unsubscribeToken(userId: number): string {
  return createHmac("sha256", env.jwtSecret).update(`unsub:${userId}`).digest("hex").slice(0, 32);
}

export function verifyUnsubscribeToken(userId: number, token: string): boolean {
  const expected = Buffer.from(unsubscribeToken(userId));
  const given = Buffer.from(token);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export function unsubscribeUrl(userId: number): string {
  return `${SITE_URL}/unsubscribe?u=${userId}&t=${unsubscribeToken(userId)}`;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/* ─── Письмо ─── */
export function buildNewYearEmail(opts: { name?: string | null; unsubscribeUrl: string }): { html: string; text: string } {
  const hello = opts.name?.trim() ? `Здравствуйте, ${esc(opts.name.trim().split(/\s+/)[0])}!` : "Здравствуйте!";
  const helloText = hello.replace(/&amp;/g, "&");
  const preheader = "Спасибо, что вы с нами. В новом году будет больше рецептов и новых возможностей.";

  const p1 =
    "Заканчивается год, и нам хочется сказать вам простое «спасибо». Спасибо, что заглядываете на «Ай, настойка!», пробуете рецепты, оставляете отзывы и делаете этикетки для своих бутылок. Ваше внимание к проекту — лучшая причина делать сайт лучше.";
  const p2 =
    "В новом году нас ждёт ещё больше: новые рецепты, и классические, и совсем необычные, а ещё новые возможности на сайте — о них мы расскажем, как только они будут готовы.";
  const p3 =
    "От всей души желаем вам тёплого года, добрых друзей за столом, спокойных праздников и, конечно, вкусных напитков, настоянных своими руками. С Новым годом и наступающим Рождеством!";
  const sign = "Команда «Ай, настойка!»";
  const note = "Отдыхайте ответственно. Сайт предназначен для лиц старше 18 лет.";

  const button = (href: string, label: string, primary: boolean) =>
    `<td style="padding:0 6px 10px 6px;" align="center"><a href="${href}" style="display:inline-block;padding:12px 22px;border-radius:10px;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:bold;text-decoration:none;${
      primary ? "background:#b87333;color:#ffffff;border:1px solid #b87333;" : "background:#ffffff;color:#8b5a2b;border:1px solid #d4a574;"
    }">${label}</a></td>`;

  const html = `<!DOCTYPE html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only">
<title>${esc(SUBJECT)}</title></head>
<body style="margin:0;padding:0;background:#faf6f0;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#faf6f0;">${esc(preheader)}&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#faf6f0;"><tr><td align="center" style="padding:24px 12px;">
  <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#ffffff;border:1px solid #e8ddd0;border-radius:16px;overflow:hidden;">
    <tr><td style="padding:0;line-height:0;font-size:0;"><a href="${SITE_URL}"><img src="${SITE_URL}/email/newyear-header.png" width="600" alt="Ай, настойка! — с Новым годом" style="display:block;width:100%;max-width:600px;height:auto;border:0;"></a></td></tr>
    <tr><td style="padding:28px 32px 8px 32px;font-family:Georgia,'Times New Roman',serif;color:#2c1810;">
      <h1 style="margin:0 0 6px 0;font-size:28px;line-height:1.25;font-weight:bold;color:#2c1810;">С Новым годом и Рождеством!</h1>
    </td></tr>
    <tr><td style="padding:8px 32px 0 32px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.65;color:#6b4c3a;">
      <p style="margin:0 0 14px 0;color:#2c1810;font-weight:bold;">${hello}</p>
      <p style="margin:0 0 14px 0;">${p1}</p>
      <p style="margin:0 0 14px 0;">${p2}</p>
      <p style="margin:0 0 6px 0;">${p3}</p>
    </td></tr>
    <tr><td align="center" style="padding:20px 26px 6px 26px;">
      <table role="presentation" cellpadding="0" cellspacing="0"><tr>
        ${button(`${SITE_URL}/recipes`, "Рецепты на праздничный стол", true)}
        ${button(`${SITE_URL}/label/povod/novyj-god`, "Подарочная этикетка", false)}
      </tr></table>
    </td></tr>
    <tr><td style="padding:14px 32px 28px 32px;font-family:Georgia,'Times New Roman',serif;font-size:17px;color:#8b5a2b;font-style:italic;">${sign}</td></tr>
    <tr><td style="background:#fff8f0;border-top:1px solid #e8ddd0;padding:18px 32px;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.6;color:#8a7260;">
      ${note}<br>
      Вы получили это письмо, потому что зарегистрированы на <a href="${SITE_URL}" style="color:#8b5a2b;">ai-nastoika.ru</a>. Не хотите получать такие письма? <a href="${opts.unsubscribeUrl}" style="color:#8b5a2b;">Отписаться</a>.
    </td></tr>
  </table>
</td></tr></table>
</body></html>`;

  const text = [
    "С Новым годом и Рождеством!",
    "",
    helloText,
    "",
    p1,
    "",
    p2,
    "",
    p3,
    "",
    `Рецепты на праздничный стол: ${SITE_URL}/recipes`,
    `Подарочная этикетка: ${SITE_URL}/label/povod/novyj-god`,
    "",
    sign,
    "",
    note,
    `Отписаться от писем: ${opts.unsubscribeUrl}`,
  ].join("\n");

  return { html, text };
}

async function sendOne(user: { id: number; email: string; name: string | null }): Promise<boolean> {
  const url = unsubscribeUrl(user.id);
  const { html, text } = buildNewYearEmail({ name: user.name, unsubscribeUrl: url });
  return sendEmail({
    to: user.email,
    subject: SUBJECT,
    html,
    text,
    fromName: "Ай, настойка!",
    replyTo: REPLY_TO,
    headers: { "List-Unsubscribe": `<${url}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
  });
}

/** Тестовое письмо одному адресу (ссылка отписки в нём рабочая — для проверки). */
export async function sendTest(user: { id: number; email: string; name: string | null }): Promise<boolean> {
  return sendOne(user);
}

/* ─── Кому слать и как идёт отправка ─── */
export async function newsletterStats() {
  const db = getDb();
  const [row] = await db
    .select({
      total: sql<number>`count(*)`,
      unverified: sql<number>`sum(${users.emailVerified} = 0)`,
      optedOut: sql<number>`sum(${users.emailVerified} = 1 and ${users.newsletterOptout} = 1)`,
    })
    .from(users);
  const logs = await db
    .select({ status: newsletterLog.status, n: sql<number>`count(*)` })
    .from(newsletterLog)
    .where(eq(newsletterLog.campaign, CAMPAIGN))
    .groupBy(newsletterLog.status);
  const sent = Number(logs.find((l) => l.status === "sent")?.n ?? 0);
  const failed = Number(logs.find((l) => l.status === "failed")?.n ?? 0);
  const eligible = await eligibleUsers();
  return {
    total: Number(row?.total ?? 0),
    unverified: Number(row?.unverified ?? 0),
    optedOut: Number(row?.optedOut ?? 0),
    sent,
    failed,
    pending: eligible.length, // подходят и ещё не получили (включая неудачные)
    running,
  };
}

async function eligibleUsers() {
  const db = getDb();
  const rows = await db
    .select({ id: users.id, email: users.email, name: users.name, logStatus: newsletterLog.status })
    .from(users)
    .leftJoin(newsletterLog, and(eq(newsletterLog.userId, users.id), eq(newsletterLog.campaign, CAMPAIGN)))
    .where(and(eq(users.emailVerified, 1), eq(users.newsletterOptout, 0)));
  return rows.filter((r) => r.logStatus !== "sent");
}

let running = false;

/** Запускает рассылку в фоне. Возвращает false, если она уже идёт. */
export function startCampaign(): boolean {
  if (running) return false;
  running = true;
  void (async () => {
    try {
      const db = getDb();
      const list = await eligibleUsers();
      for (const u of list) {
        const ok = await sendOne(u);
        await db
          .insert(newsletterLog)
          .values({ campaign: CAMPAIGN, userId: u.id, email: u.email, status: ok ? "sent" : "failed", error: ok ? null : "см. pm2 logs" })
          .onDuplicateKeyUpdate({ set: { status: ok ? "sent" : "failed", error: ok ? null : "см. pm2 logs", sentAt: new Date() } });
        await new Promise((r) => setTimeout(r, PAUSE_MS));
      }
    } catch (err) {
      console.error("[newsletter] рассылка прервана:", err);
    } finally {
      running = false;
    }
  })();
  return true;
}

/* ─── Отписка/возврат ─── */
export async function setOptout(userId: number, optout: boolean): Promise<void> {
  await getDb().update(users).set({ newsletterOptout: optout ? 1 : 0 }).where(eq(users.id, userId));
}
