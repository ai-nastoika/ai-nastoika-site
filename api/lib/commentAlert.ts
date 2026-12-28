/** Telegram-уведомление админу о новом отзыве/комментарии (см. adminAlerts.ts). */
import { eq } from "drizzle-orm";
import { getDb } from "../queries/connection";
import { places, recipes } from "@db/schema";
import { escapeHtml } from "./telegram";
import { notifyAdminTelegram } from "./adminAlerts";

const SITE_URL = (process.env.SITE_URL || "https://ai-nastoika.ru").replace(/\/+$/, "");
const RATING_LABEL: Record<string, string> = { green: "🟢 Отлично", yellow: "🟡 Нормально", red: "🔴 Плохо" };

export async function notifyNewComment(c: {
  commentId: number;
  recipeId?: number;
  placeId?: number;
  authorName: string;
  text: string;
  rating?: string;
}): Promise<void> {
  try {
    const db = getDb();
    let where = "";
    let url = SITE_URL;
    if (c.recipeId != null) {
      const [r] = await db.select({ title: recipes.title, slug: recipes.slug }).from(recipes).where(eq(recipes.id, c.recipeId));
      if (r) {
        where = `к рецепту «${escapeHtml(r.title)}»`;
        url = `${SITE_URL}/recipe/${r.slug}`;
      }
    } else if (c.placeId != null) {
      const [p] = await db.select({ name: places.name, slug: places.slug }).from(places).where(eq(places.id, c.placeId));
      if (p) {
        where = `к заведению «${escapeHtml(p.name)}»`;
        url = `${SITE_URL}/place/${p.slug}`;
      }
    }
    const text = c.text.length > 700 ? c.text.slice(0, 700) + "…" : c.text;
    const lines = [
      `💬 <b>Новый отзыв ${where}</b>`.replace("  ", " "),
      `${c.rating ? (RATING_LABEL[c.rating] ?? "") + " · " : ""}${escapeHtml(c.authorName)}`,
      "",
      escapeHtml(text),
    ];
    await notifyAdminTelegram(lines.join("\n"), [
      [
        { text: "Открыть", url },
        { text: "🗑 Удалить", callback_data: `x:${c.commentId}` },
      ],
    ]);
  } catch (err) {
    console.error("[comment-alert] ошибка:", err);
  }
}
