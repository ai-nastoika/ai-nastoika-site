/**
 * Уведомления админу в Telegram (новые отзывы и т. п.).
 *
 * Получатели: chat_id из ADMIN_TELEGRAM_CHAT_IDS + привязанные Telegram-чаты
 * пользователей с ролью admin. Функции не бросают исключений: уведомление
 * не должно ломать сохранение отзыва.
 */
import { eq, isNotNull, and } from "drizzle-orm";
import { getDb } from "../queries/connection";
import { users } from "@db/schema";
import { env } from "./env";
import { isTelegramConfigured, sendTelegramMessage, type InlineKeyboard } from "./telegram";

export async function adminTelegramChats(): Promise<string[]> {
  const set = new Set<string>(env.adminTelegramChatIds);
  try {
    const rows = await getDb()
      .select({ chat: users.telegramChatId })
      .from(users)
      .where(and(eq(users.role, "admin"), isNotNull(users.telegramChatId)));
    for (const r of rows) if (r.chat) set.add(r.chat);
  } catch (err) {
    console.error("[admin-alerts] не удалось получить чаты админов:", err);
  }
  return [...set];
}

export async function isAdminChat(chatId: string): Promise<boolean> {
  return (await adminTelegramChats()).includes(chatId);
}

export async function notifyAdminTelegram(html: string, keyboard?: InlineKeyboard): Promise<void> {
  if (!isTelegramConfigured()) return;
  try {
    for (const chat of await adminTelegramChats()) {
      await sendTelegramMessage(chat, html, keyboard);
    }
  } catch (err) {
    console.error("[admin-alerts] не удалось отправить:", err);
  }
}
