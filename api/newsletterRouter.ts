import { z } from "zod";
import { createRouter, adminQuery } from "./middleware";
import { SUBJECT, buildNewYearEmail, newsletterStats, sendTest, startCampaign, unsubscribeUrl } from "./lib/newsletter";

/* Раздел «Рассылка» в админке: предпросмотр, тест себе, отправка всем, статус. */
export const newsletterRouter = createRouter({
  info: adminQuery.query(async () => ({ subject: SUBJECT, ...(await newsletterStats()) })),

  preview: adminQuery.query(async ({ ctx }) => {
    const { html } = buildNewYearEmail({ name: ctx.user.name, unsubscribeUrl: unsubscribeUrl(ctx.user.id) });
    return { html };
  }),

  // Тест уходит на указанный адрес (по умолчанию — email аккаунта админа).
  // Ссылка отписки в тесте относится к аккаунту админа — не нажимайте её, если не хотите отписаться.
  sendTest: adminQuery
    .input(z.object({ email: z.string().trim().email("Некорректный email").optional() }))
    .mutation(async ({ ctx, input }) => {
      const to = input.email || ctx.user.email;
      const ok = await sendTest({ id: ctx.user.id, email: to, name: ctx.user.name });
      if (!ok) throw new Error("Не удалось отправить тест — смотрите pm2 logs (RESEND_API_KEY, домен в Resend).");
      return { to };
    }),

  sendAll: adminQuery.input(z.object({ confirm: z.literal(true) })).mutation(async () => {
    const started = startCampaign();
    if (!started) throw new Error("Рассылка уже идёт — подождите, пока она закончится.");
    return { started };
  }),
});
