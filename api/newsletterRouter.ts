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

  sendTest: adminQuery.mutation(async ({ ctx }) => {
    const ok = await sendTest({ id: ctx.user.id, email: ctx.user.email, name: ctx.user.name });
    if (!ok) throw new Error("Не удалось отправить тест — смотрите pm2 logs (RESEND_API_KEY, домен в Resend).");
    return { to: ctx.user.email };
  }),

  sendAll: adminQuery.input(z.object({ confirm: z.literal(true) })).mutation(async () => {
    const started = startCampaign();
    if (!started) throw new Error("Рассылка уже идёт — подождите, пока она закончится.");
    return { started };
  }),
});
