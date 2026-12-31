import { z } from "zod";
import { listRecentConversations, finishConversation, resumeConversation } from "./lib/aiConversations";
import { router, publicProcedure, authedProcedure, db, users, recipes, createToken, bcrypt } from "./trpc";
import { eq, and, count, desc, sql, getTableColumns, isNotNull } from "drizzle-orm";
import { comments, commentLikes, feedback, transactions, users as usersFull, places } from "../db/schema";
// ^ users из "./trpc" — устаревшая копия схемы без free_requests_left/balance_kopecks
//   (см. api/trpc.ts). usersFull — актуальная таблица из db/schema.ts, с этими полями.
//   Используется ниже только там, где эти поля реально нужны (list/grant*).
import { sendEmail } from "./lib/email";
import crypto from "crypto";
import { checkRateLimit, getClientIp } from "./lib/rateLimit";
import { getEmailValidationError } from "./lib/emailDomains";
import { TRPCError } from "@trpc/server";
import { getDb } from "./queries/connection";
import { labelTemplateRouter } from "./labelTemplateRouter";
import { recipeRouter } from "./recipeRouter";
import { savedLabelsRouter } from "./savedLabelsRouter";
import { placeRouter } from "./placeRouter";
import { labelExampleRouter } from "./labelExampleRouter";
import { labelBeforeAfterRouter } from "./labelBeforeAfterRouter";
import { labelOccasionRouter } from "./labelOccasionRouter";
import { placeSubmissionRouter } from "./placeSubmissionRouter";
import { favoritesRouter } from "./favoritesRouter";
import { recipeConsultRouter } from "./recipeConsultRouter";
import { infusionRouter } from "./infusionRouter";
import { notifyRouter } from "./notifyRouter";
import { infusionConsultRouter } from "./infusionConsultRouter";
import { tasteCalculatorRouter } from "./tasteCalculatorRouter";
import { tasteBuilderRouter } from "./tasteBuilderRouter";
import { abvEstimatorRouter } from "./abvEstimatorRouter";
import { labelGeneratorRouter } from "./labelGeneratorRouter";
import { adminStatsRouter } from "./adminStatsRouter";
import { balanceRouter } from "./balanceRouter";
import { donationRouter } from "./donationRouter";
import { recipeParserRouter } from "./recipeParser";
import { distillerConsultRouter } from "./distillerConsultRouter";
import { placeParserRouter } from "./placeParser";
import { submissionRouter } from "./submissionRouter";
import { siteSettingsRouter } from "./siteSettingsRouter";
import { newsletterRouter } from "./newsletterRouter";
import { notifyNewComment } from "./lib/commentAlert";

// ─── Email уведомление админу ───
async function notifyAdmin(subject: string, html: string) {
  await sendEmail({ to: "ai-nastoika@mail.ru", subject, html });
}

// ─── Admin procedure ───
const adminProcedure = authedProcedure.use(async (opts) => {
  const { ctx } = opts;
  if (ctx.user.role !== "admin") throw new Error("FORBIDDEN");
  return opts.next({ ctx });
});

export const appRouter = router({
  ping: publicProcedure.query(() => ({ ok: true, ts: Date.now() })),

  auth: router({
    register: publicProcedure
      .input(z.object({ email: z.string().email(), password: z.string().min(8, "Пароль должен быть не короче 8 символов"), name: z.string().optional() }))
      .mutation(async ({ input, ctx }) => {
        // Защита от массовой регистрации ботом — не больше 5 регистраций
        // с одного IP за час. Реальным людям этого достаточно с большим
        // запасом (никто не регистрирует 6 аккаунтов за час вручную).
        const ip = getClientIp((ctx as { req: Request }).req);
        const rl = checkRateLimit(`register:${ip}`, 5, 60 * 60 * 1000);
        if (!rl.allowed) {
          throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: `Слишком много регистраций подряд. Попробуйте через ${Math.ceil(rl.retryAfterSec / 60)} мин.` });
        }

        // Регистрация только с российской почтой (ФЗ от 01.01.2025).
        const emailError = getEmailValidationError(input.email.trim());
        if (emailError) throw new TRPCError({ code: "BAD_REQUEST", message: emailError });

        const existing = await db.select().from(users).where(eq(users.email, input.email));
        if (existing.length > 0) throw new Error("Email already registered");
        const passwordHash = bcrypt.hashSync(input.password, 10);
        const verifyToken = crypto.randomBytes(32).toString("hex");
        const verifyExpires = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 часа
        const result = await db.insert(users).values({
          email: input.email,
          passwordHash,
          name: input.name || input.email.split("@")[0],
          role: "user",
          emailVerified: 0,
          emailVerifyToken: verifyToken,
          emailVerifyExpires: verifyExpires,
        });
        const userId = Number(result[0].insertId);
        const siteUrl = process.env.SITE_URL || "https://dev.ai-nastoika.ru";
        await sendEmail({
          to: input.email,
          subject: "Подтвердите email — Ай, настойка!",
          html: `
            <div style="font-family: sans-serif; max-width: 480px; margin: 0 auto; padding: 32px 24px;">
              <h1 style="font-size: 24px; color: #1a1a1a;">🍹 Ай, настойка!</h1>
              <p style="font-size: 16px; color: #333; line-height: 1.6;">
                Здравствуйте, ${input.name || input.email.split("@")[0]}!<br/>
                Подтвердите вашу электронную почту чтобы начать пользоваться сайтом.
              </p>
              <a href="${siteUrl}/login?verify=${verifyToken}"
                style="display: inline-block; margin: 24px 0; padding: 14px 32px; background: #8B4513; color: #fff; text-decoration: none; border-radius: 8px; font-size: 16px; font-weight: 600;">
                Подтвердить email
              </a>
              <p style="font-size: 13px; color: #aaa; margin-top: 32px;">
                Ссылка действительна 24 часа. Если вы не регистрировались — просто проигнорируйте это письмо.
              </p>
            </div>
          `,
        });
        await notifyAdmin(
          "👤 Новый пользователь — AI Настойка",
          `<p><b>Новый пользователь зарегистрировался!</b></p>
           <p>Имя: ${input.name || input.email.split("@")[0]}</p>
           <p>Email: ${input.email}</p>`
        );
        return { success: true, message: "Письмо с подтверждением отправлено на " + input.email };
      }),

    verifyEmail: publicProcedure
      .input(z.object({ token: z.string() }))
      .mutation(async ({ input }) => {
        const rows = await db.select().from(users).where(eq(users.emailVerifyToken, input.token));
        if (rows.length === 0) throw new Error("Неверная или устаревшая ссылка подтверждения");
        const user = rows[0];
        if (user.emailVerified) return { success: true, message: "Email уже подтверждён" };
        if (user.emailVerifyExpires && user.emailVerifyExpires < new Date()) {
          throw new Error("Ссылка подтверждения истекла. Запросите новую.");
        }
        await db.update(users).set({
          emailVerified: 1,
          emailVerifyToken: null,
          emailVerifyExpires: null,
        }).where(eq(users.id, user.id));
        const token = await createToken(user.id, user.email, user.role);
        return { success: true, token, user: { id: user.id, name: user.name, email: user.email, role: user.role } };
      }),

    resendVerification: publicProcedure
      .input(z.object({ email: z.string().email() }))
      .mutation(async ({ input }) => {
        const rows = await db.select().from(users).where(eq(users.email, input.email));
        if (rows.length === 0) throw new Error("Email не найден");
        const user = rows[0];
        if (user.emailVerified) throw new Error("Email уже подтверждён");
        const verifyToken = crypto.randomBytes(32).toString("hex");
        const verifyExpires = new Date(Date.now() + 24 * 60 * 60 * 1000);
        await db.update(users).set({ emailVerifyToken: verifyToken, emailVerifyExpires: verifyExpires }).where(eq(users.id, user.id));
        const siteUrl = process.env.SITE_URL || "https://dev.ai-nastoika.ru";
        await sendEmail({
          to: input.email,
          subject: "Подтвердите email — Ай, настойка!",
          html: `
            <div style="font-family: sans-serif; max-width: 480px; margin: 0 auto; padding: 32px 24px;">
              <h1 style="font-size: 24px; color: #1a1a1a;">🍹 Ай, настойка!</h1>
              <p style="font-size: 16px; color: #333; line-height: 1.6;">
                Подтвердите вашу электронную почту:
              </p>
              <a href="${siteUrl}/login?verify=${verifyToken}"
                style="display: inline-block; margin: 24px 0; padding: 14px 32px; background: #8B4513; color: #fff; text-decoration: none; border-radius: 8px; font-size: 16px; font-weight: 600;">
                Подтвердить email
              </a>
              <p style="font-size: 13px; color: #aaa; margin-top: 32px;">
                Ссылка действительна 24 часа.
              </p>
            </div>
          `,
        });
        return { success: true, message: "Письмо отправлено повторно" };
      }),

    /* ── Восстановление пароля, шаг 1: запрос ссылки на email ──
       Намеренно ВСЕГДА возвращает один и тот же успешный ответ, независимо
       от того, существует ли такой email в базе — иначе форма превращается
       в способ проверить, зарегистрирован ли конкретный человек на сайте
       (email enumeration). Письмо реально уходит только если email найден. */
    requestPasswordReset: publicProcedure
      .input(z.object({ email: z.string().email() }))
      .mutation(async ({ input, ctx }) => {
        const ip = getClientIp((ctx as { req: Request }).req);
        const rl = checkRateLimit(`password-reset-request:${ip}`, 5, 60 * 60 * 1000);
        if (!rl.allowed) {
          throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: `Слишком много запросов. Попробуйте через ${Math.ceil(rl.retryAfterSec / 60)} мин.` });
        }

        const rows = await getDb().select().from(usersFull).where(eq(usersFull.email, input.email));
        if (rows.length > 0) {
          const user = rows[0];
          const resetToken = crypto.randomBytes(32).toString("hex");
          const resetExpires = new Date(Date.now() + 60 * 60 * 1000); // 1 час
          await getDb().update(usersFull).set({ passwordResetToken: resetToken, passwordResetExpires: resetExpires }).where(eq(usersFull.id, user.id));

          const siteUrl = process.env.SITE_URL || "https://dev.ai-nastoika.ru";
          await sendEmail({
            to: input.email,
            subject: "Восстановление пароля — Ай, настойка!",
            html: `
              <div style="font-family: sans-serif; max-width: 480px; margin: 0 auto; padding: 32px 24px;">
                <h1 style="font-size: 24px; color: #1a1a1a;">🍹 Ай, настойка!</h1>
                <p style="font-size: 16px; color: #333; line-height: 1.6;">
                  Кто-то (надеемся, что вы) запросил восстановление пароля для этого аккаунта.
                </p>
                <a href="${siteUrl}/reset-password?token=${resetToken}"
                  style="display: inline-block; margin: 24px 0; padding: 14px 32px; background: #8B4513; color: #fff; text-decoration: none; border-radius: 8px; font-size: 16px; font-weight: 600;">
                  Придумать новый пароль
                </a>
                <p style="font-size: 13px; color: #aaa; margin-top: 32px;">
                  Ссылка действительна 1 час. Если это были не вы — просто проигнорируйте это письмо, пароль останется прежним.
                </p>
              </div>
            `,
          });
        }

        return { success: true, message: "Если такой email зарегистрирован, на него отправлена ссылка для восстановления пароля" };
      }),

    /* ── Восстановление пароля, шаг 2: собственно смена пароля по токену из письма ── */
    resetPassword: publicProcedure
      .input(z.object({ token: z.string().min(1), newPassword: z.string().min(8, "Пароль должен быть не короче 8 символов") }))
      .mutation(async ({ input, ctx }) => {
        // Токен — 32 случайных байта (64 hex-символа), перебором не угадать
        // за разумное время, но лимит всё равно ставим — просто чтобы никто
        // не долбил эндпоинт скриптом без всякой цели.
        const ip = getClientIp((ctx as { req: Request }).req);
        const rl = checkRateLimit(`password-reset-confirm:${ip}`, 20, 60 * 60 * 1000);
        if (!rl.allowed) {
          throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Слишком много попыток. Попробуйте позже" });
        }

        const rows = await getDb().select().from(usersFull).where(eq(usersFull.passwordResetToken, input.token));
        if (rows.length === 0) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Ссылка недействительна или уже использована" });
        }
        const user = rows[0];
        if (!user.passwordResetExpires || user.passwordResetExpires < new Date()) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Срок действия ссылки истёк, запросите новую" });
        }

        const passwordHash = bcrypt.hashSync(input.newPassword, 10);
        // Токен одноразовый — сразу гасим после использования, чтобы им
        // нельзя было воспользоваться повторно, даже если письмо перехватят.
        await getDb().update(usersFull).set({ passwordHash, passwordResetToken: null, passwordResetExpires: null }).where(eq(usersFull.id, user.id));

        return { success: true };
      }),

    login: publicProcedure
      .input(z.object({ email: z.string(), password: z.string() }))
      .mutation(async ({ input, ctx }) => {
        // Защита от перебора пароля: лимит и по IP (не долбить много разных
        // аккаунтов с одного адреса), и отдельно по email (не перебирать
        // конкретный аккаунт через много IP/прокси). 10 попыток за 15 минут —
        // с запасом для человека, который просто забыл, какой у него пароль.
        const ip = getClientIp((ctx as { req: Request }).req);
        const rlIp = checkRateLimit(`login-ip:${ip}`, 20, 15 * 60 * 1000);
        const rlEmail = checkRateLimit(`login-email:${input.email.toLowerCase()}`, 10, 15 * 60 * 1000);
        if (!rlIp.allowed || !rlEmail.allowed) {
          const retryAfterSec = Math.max(rlIp.allowed ? 0 : rlIp.retryAfterSec, rlEmail.allowed ? 0 : rlEmail.retryAfterSec);
          throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: `Слишком много попыток входа. Попробуйте через ${Math.ceil(retryAfterSec / 60)} мин.` });
        }

        const rows = await db.select().from(users).where(eq(users.email, input.email));
        if (rows.length === 0) throw new Error("Invalid credentials");
        const user = rows[0];
        if (!bcrypt.compareSync(input.password, user.passwordHash)) throw new Error("Invalid credentials");
        if (!user.emailVerified) {
          throw new Error("EMAIL_NOT_VERIFIED");
        }
        const token = await createToken(user.id, user.email, user.role);
        return { token, user: { id: user.id, name: user.name, email: user.email, role: user.role } };
      }),

    me: publicProcedure.query(async ({ ctx }) => {
      // Support both old (token string) and new (user object) context
      if ((ctx as any).user) {
        const user = (ctx as any).user;
        const { users: usersTable } = await import("@db/schema");
        const { eq } = await import("drizzle-orm");
        const dbUser = await getDb().query.users.findFirst({ where: eq(usersTable.id, user.id) });
        if (!dbUser) return null;
        return { id: dbUser.id, name: dbUser.name, email: dbUser.email, role: dbUser.role, emailVerified: dbUser.emailVerified, avatar: dbUser.avatar, isDonor: dbUser.isDonor };
      }
      const token = (ctx as any).token;
      if (!token) return null;
      const { getAuthUser } = await import("./trpc");
      const user = await getAuthUser(token);
      if (!user) return null;
      // Легаси-ветка (старый контекст по строковому token) — legacy-схема users
      // в ./trpc не знает про isDonor, поэтому здесь безопасное значение по
      // умолчанию; в реальности этот путь не используется — createContext
      // (api/context.ts) всегда выставляет ctx.user, см. первую ветку выше.
      return { id: user.id, name: user.name, email: user.email, role: user.role, emailVerified: user.emailVerified, avatar: user.avatar, isDonor: false };
    }),

    logout: publicProcedure.mutation(() => ({ success: true })),

    changePassword: authedProcedure
      .input(z.object({ currentPassword: z.string(), newPassword: z.string().min(8, "Пароль должен быть не короче 8 символов") }))
      .mutation(async ({ input, ctx }) => {
        // На случай кражи токена без знания пароля — не даём перебирать
        // currentPassword бесконечно даже авторизованным запросом.
        const rl = checkRateLimit(`change-password:${ctx.userId}`, 10, 15 * 60 * 1000);
        if (!rl.allowed) {
          throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: `Слишком много попыток. Попробуйте через ${Math.ceil(rl.retryAfterSec / 60)} мин.` });
        }
        const rows = await db.select().from(users).where(eq(users.id, ctx.userId));
        if (rows.length === 0) throw new Error("User not found");
        const user = rows[0];
        if (!bcrypt.compareSync(input.currentPassword, user.passwordHash)) {
          throw new Error("Неверный текущий пароль");
        }
        const passwordHash = bcrypt.hashSync(input.newPassword, 10);
        await db.update(users).set({ passwordHash }).where(eq(users.id, ctx.userId));
        return { success: true };
      }),

    updateProfile: authedProcedure
      .input(z.object({ name: z.string().trim().min(2, "Имя должно быть не короче 2 символов").max(50, "Имя слишком длинное — максимум 50 символов").optional() }))
      .mutation(async ({ input, ctx }) => {
        if (input.name) await db.update(users).set({ name: input.name }).where(eq(users.id, ctx.userId));
        return { success: true };
      }),

    updateAvatar: authedProcedure
      .input(z.object({ avatar: z.string().max(255) }))
      .mutation(async ({ input, ctx }) => {
        await db.update(users).set({ avatar: input.avatar }).where(eq(users.id, ctx.userId));
        return { success: true };
      }),
  }),

  // ─── Управление пользователями ───
  user: router({
    list: adminProcedure.query(async () => {
      return db.select({
        id: usersFull.id,
        email: usersFull.email,
        name: usersFull.name,
        role: usersFull.role,
        createdAt: usersFull.createdAt,
        freeRequestsLeft: usersFull.freeRequestsLeft,
        balanceKopecks: usersFull.balanceKopecks,
      }).from(usersFull);
    }),

    setRole: adminProcedure
      .input(z.object({ userId: z.number(), role: z.enum(["user", "editor", "admin"]) }))
      .mutation(async ({ input, ctx }) => {
        if (input.userId === ctx.userId) throw new Error("Нельзя изменить свою роль");
        await db.update(users).set({ role: input.role }).where(eq(users.id, input.userId));
        return { success: true };
      }),

    delete: adminProcedure
      .input(z.object({ userId: z.number() }))
      .mutation(async ({ input, ctx }) => {
        if (input.userId === ctx.userId) throw new Error("Нельзя удалить себя");
        await db.delete(users).where(eq(users.id, input.userId));
        return { success: true };
      }),

    /* ── Выдать пользователю N бесплатных ИИ-запросов (админ) ── */
    grantFreeRequests: adminProcedure
      .input(z.object({ userId: z.number(), amount: z.number().int().min(1).max(1000) }))
      .mutation(async ({ input }) => {
        await db
          .update(usersFull)
          .set({ freeRequestsLeft: sql`${usersFull.freeRequestsLeft} + ${input.amount}` })
          .where(eq(usersFull.id, input.userId));
        return { success: true };
      }),

    /* ── Начислить пользователю баланс в рублях (админ) ──
       Пишет запись в transactions, чтобы начисление было видно в истории
       баланса личного кабинета — так же, как обычное пополнение через ЮKassa. */
    grantBalance: adminProcedure
      .input(z.object({ userId: z.number(), amountRub: z.number().min(1).max(100000) }))
      .mutation(async ({ input, ctx }) => {
        const amountKopecks = Math.round(input.amountRub * 100);

        await db
          .update(usersFull)
          .set({ balanceKopecks: sql`${usersFull.balanceKopecks} + ${amountKopecks}` })
          .where(eq(usersFull.id, input.userId));

        const [updated] = await db
          .select({ balanceKopecks: usersFull.balanceKopecks })
          .from(usersFull)
          .where(eq(usersFull.id, input.userId));

        await db.insert(transactions).values({
          userId: input.userId,
          type: "admin_topup",
          amountKopecks,
          balanceAfter: updated?.balanceKopecks ?? 0,
          meta: { reason: "admin_grant", grantedBy: ctx.userId },
        });

        return { success: true };
      }),

    /* ── Запрос на удаление аккаунта — создаёт тикет в "Обращения" (не удаляет
       ничего автоматически, обработка вручную админом в течение 7 рабочих дней,
       как обещано на странице "Правила") + подтверждение на почту пользователю. ── */
    requestDeletion: authedProcedure
      .input(z.object({ reason: z.string().max(1000).optional() }))
      .mutation(async ({ input, ctx }) => {
        const [user] = await db.select().from(usersFull).where(eq(usersFull.id, ctx.userId));
        if (!user) throw new Error("Пользователь не найден");

        const reasonText = input.reason?.trim() || "Причина не указана";

        await db.insert(feedback).values({
          userId: ctx.userId,
          name: user.name ?? "Без имени",
          email: user.email,
          topic: "account_deletion",
          message: reasonText,
          status: "new",
        });

        await notifyAdmin(
          `🗑 Запрос на удаление аккаунта — ${user.email}`,
          `<div style="font-family: sans-serif; max-width: 480px;">
            <h2>🗑 Запрос на удаление аккаунта</h2>
            <p><b>От:</b> ${user.name ?? "Без имени"} (${user.email})</p>
            <p><b>ID пользователя:</b> ${ctx.userId}</p>
            <p><b>Причина:</b></p>
            <p>${reasonText.replace(/\n/g, "<br/>")}</p>
            <hr/>
            <p style="color:#888;font-size:13px;">Обработайте в течение 7 рабочих дней (обещано на странице «Правила»). После фактического удаления — ответьте на тикет письмом-подтверждением через раздел «Обращения».</p>
          </div>`
        );

        await sendEmail({
          to: user.email,
          subject: "Ваш запрос на удаление аккаунта принят",
          html: `<div style="font-family: sans-serif; max-width: 480px;">
            <h2>Запрос на удаление аккаунта принят</h2>
            <p>Здравствуйте!</p>
            <p>Мы получили ваш запрос на удаление аккаунта на сайте «Ай, настойка!» (${user.email}).</p>
            <p>Ваш аккаунт и все связанные с ним данные — профиль, рецепты, комментарии, история ИИ-запросов, история операций по балансу — будут полностью удалены в течение <b>7 рабочих дней</b>, в соответствии с требованиями законодательства о персональных данных (152-ФЗ «О персональных данных»).</p>
            <p>Если вы передумали — просто ответьте на это письмо в течение указанного срока, и мы отменим удаление.</p>
            <p>После фактического удаления вы получите отдельное письмо с подтверждением.</p>
            <hr/>
            <p style="color:#888;font-size:13px;">С уважением,<br/>Команда «Ай, настойка!»</p>
          </div>`,
        });

        return { success: true };
      }),
  }),

  // ─── Рецепты ───
  recipe: recipeRouter,

  // ─── Комментарии и отзывы с оценкой "рюмками" ───
  comment: router({
    /* input: ровно один из recipeId/placeId */
    list: publicProcedure
      .input(z.object({ recipeId: z.number().optional(), placeId: z.number().optional() }))
      .query(async ({ input }) => {
        const condition = input.recipeId != null ? eq(comments.recipeId, input.recipeId) : eq(comments.placeId, input.placeId!);
        return db
          .select({
            id: comments.id,
            text: comments.text,
            rating: comments.rating,
            createdAt: comments.createdAt,
            likes: comments.likes,
            userId: comments.userId,
            authorName: users.name,
          })
          .from(comments)
          .leftJoin(users, eq(comments.userId, users.id))
          .where(condition)
          .orderBy(desc(comments.createdAt));
      }),

    /* Сколько зелёных/жёлтых/красных отзывов у рецепта или места — для рюмок на карточках/странице */
    ratingSummary: publicProcedure
      .input(z.object({ recipeId: z.number().optional(), placeId: z.number().optional() }))
      .query(async ({ input }) => {
        const condition = input.recipeId != null ? eq(comments.recipeId, input.recipeId) : eq(comments.placeId, input.placeId!);
        const rows = await db
          .select({ rating: comments.rating, n: count() })
          .from(comments)
          .where(condition)
          .groupBy(comments.rating);
        const summary = { green: 0, yellow: 0, red: 0 };
        for (const row of rows) {
          if (row.rating === "green" || row.rating === "yellow" || row.rating === "red") {
            summary[row.rating] = Number(row.n);
          }
        }
        return summary;
      }),

    /* Лента свежих отзывов для главной: только отзывы к рецептам, у которых есть
       оценка-рюмка и текст. От одного рецепта берём самый свежий отзыв — чтобы
       лента не превратилась в обсуждение одного рецепта. Имя сокращаем до
       «Алексей И.»: на главной его видят все, незачем показывать фамилию целиком. */
    latestReviews: publicProcedure.query(async () => {
      const rows = await db
        .select({
          id: comments.id,
          text: comments.text,
          rating: comments.rating,
          createdAt: comments.createdAt,
          userName: users.name,
          guestName: comments.authorName,
          recipeTitle: recipes.title,
          recipeSlug: recipes.slug,
          recipeImage: recipes.heroImage,
        })
        .from(comments)
        .innerJoin(recipes, eq(comments.recipeId, recipes.id))
        .leftJoin(users, eq(comments.userId, users.id))
        .where(and(isNotNull(comments.recipeId), isNotNull(comments.rating)))
        .orderBy(desc(comments.createdAt))
        .limit(40);

      const shortName = (full: string | null) => {
        const parts = (full ?? "").trim().split(/\s+/).filter(Boolean);
        if (parts.length === 0) return "Гость";
        return parts.length > 1 ? `${parts[0]} ${parts[1][0].toUpperCase()}.` : parts[0];
      };
      const excerpt = (t: string) => {
        const clean = t.replace(/\s+/g, " ").trim();
        if (clean.length <= 130) return clean;
        const cut = clean.slice(0, 130);
        return cut.slice(0, Math.max(cut.lastIndexOf(" "), 80)).replace(/[\s,.;:!?-]+$/, "") + "…";
      };

      const seen = new Set<string>();
      const out: {
        id: number; text: string; rating: "green" | "yellow" | "red"; createdAt: Date;
        author: string; recipeTitle: string; recipeSlug: string; recipeImage: string | null;
      }[] = [];
      for (const r of rows) {
        if (seen.has(r.recipeSlug)) continue;
        if (r.rating !== "green" && r.rating !== "yellow" && r.rating !== "red") continue;
        if (!r.text.trim()) continue;
        seen.add(r.recipeSlug);
        out.push({
          id: r.id,
          text: excerpt(r.text),
          rating: r.rating,
          createdAt: r.createdAt,
          author: shortName(r.userName ?? r.guestName),
          recipeTitle: r.recipeTitle,
          recipeSlug: r.recipeSlug,
          recipeImage: r.recipeImage,
        });
        if (out.length >= 6) break;
      }
      return out;
    }),

    /* Комментарии пользователя — сразу с названием, картинкой и адресом рецепта/места.
       Раньше личный кабинет ради этих подписей скачивал ВСЕ рецепты сайта (с текстами
       и ингредиентами) и ВСЕ заведения и искал нужное у себя. Места — только одобренные:
       так было и раньше (кабинет брал их из place.list), комментарий к неодобренному
       или удалённому месту в списке не показывается. */
    myComments: authedProcedure.query(async ({ ctx }) => {
      return db
        .select({
          ...getTableColumns(comments),
          recipeTitle: recipes.title,
          recipeSlug: recipes.slug,
          recipeHeroImage: recipes.heroImage,
          placeName: places.name,
          placeSlug: places.slug,
        })
        .from(comments)
        .leftJoin(recipes, eq(comments.recipeId, recipes.id))
        .leftJoin(places, and(eq(comments.placeId, places.id), eq(places.status, "approved")))
        .where(eq(comments.userId, ctx.userId));
    }),

    /* ── ID комментариев, которые лайкнул текущий пользователь — чтобы
       подсветить кнопку лайка на карточке комментария ── */
    myLikedIds: authedProcedure.query(async ({ ctx }) => {
      const rows = await db
        .select({ commentId: commentLikes.commentId })
        .from(commentLikes)
        .where(eq(commentLikes.userId, ctx.userId));
      return rows.map((r) => r.commentId);
    }),

    /* ── Лайк/анлайк (переключатель) — нельзя лайкнуть дважды благодаря
       уникальному индексу (userId, commentId) в comment_likes ── */
    toggleLike: authedProcedure
      .input(z.object({ id: z.number() }))
      .mutation(async ({ input, ctx }) => {
        const [existing] = await db
          .select()
          .from(commentLikes)
          .where(and(eq(commentLikes.userId, ctx.userId), eq(commentLikes.commentId, input.id)));

        if (existing) {
          await db.delete(commentLikes).where(eq(commentLikes.id, existing.id));
          await db.update(comments).set({ likes: sql`greatest(${comments.likes} - 1, 0)` }).where(eq(comments.id, input.id));
          return { liked: false };
        }

        await db.insert(commentLikes).values({ userId: ctx.userId, commentId: input.id });
        await db.update(comments).set({ likes: sql`${comments.likes} + 1` }).where(eq(comments.id, input.id));
        return { liked: true };
      }),

    /* Оценку можно приложить только вместе с отзывом — отдельного эндпоинта "поставить рюмку без текста" нет */
    create: authedProcedure
      .input(
        z.object({
          recipeId: z.number().optional(),
          placeId: z.number().optional(),
          text: z.string().min(1),
          rating: z.enum(["green", "yellow", "red"]).optional(),
        })
      )
      .mutation(async ({ input, ctx }) => {
        if (!input.recipeId && !input.placeId) throw new Error("Нужно указать recipeId или placeId");
        const [{ id: commentId }] = await db
          .insert(comments)
          .values({
            recipeId: input.recipeId ?? null,
            placeId: input.placeId ?? null,
            userId: ctx.userId,
            text: input.text,
            rating: input.rating ?? null,
          })
          .$returningId();

        // Отзыв публикуется сразу; админу уходит копия в Telegram с кнопкой «Удалить».
        // Не ждём отправки и не даём ей уронить ответ пользователю.
        void notifyNewComment({
          commentId,
          recipeId: input.recipeId,
          placeId: input.placeId,
          authorName: ctx.user.name || ctx.user.email?.split("@")[0] || "Без имени",
          text: input.text,
          rating: input.rating,
        });
        return { success: true };
      }),

    /* ── Редактировать свой комментарий (только автор, не админ —
       модерация правкой чужого текста без ведома автора недопустима) ── */
    update: authedProcedure
      .input(z.object({ id: z.number(), text: z.string().min(1).max(2000), rating: z.enum(["green", "yellow", "red"]).optional() }))
      .mutation(async ({ input, ctx }) => {
        const [existing] = await db.select().from(comments).where(eq(comments.id, input.id));
        if (!existing) throw new Error("Комментарий не найден");
        if (existing.userId !== ctx.userId) throw new Error("Нельзя редактировать чужой комментарий");
        await db.update(comments).set({ text: input.text, rating: input.rating ?? existing.rating }).where(eq(comments.id, input.id));
        return { success: true };
      }),

    /* ── Удалить: свой комментарий (автор) или любой (админ, модерация) ── */
    delete: authedProcedure
      .input(z.object({ id: z.number() }))
      .mutation(async ({ input, ctx }) => {
        const [existing] = await db.select().from(comments).where(eq(comments.id, input.id));
        if (!existing) return { success: true }; // уже удалён — не ошибка
        const isOwner = existing.userId === ctx.userId;
        const isAdmin = ctx.user.role === "admin";
        if (!isOwner && !isAdmin) throw new Error("Недостаточно прав для удаления этого комментария");
        await db.delete(comments).where(eq(comments.id, input.id));
        return { success: true };
      }),

    /* ── Для админ-панели: все комментарии сайта, новые сверху, с автором и рецептом/местом ── */
    listAll: adminProcedure.query(async () => {
      return db
        .select({
          id: comments.id,
          text: comments.text,
          rating: comments.rating,
          createdAt: comments.createdAt,
          recipeId: comments.recipeId,
          recipeTitle: recipes.title,
          placeId: comments.placeId,
          placeName: places.name,
          userId: comments.userId,
          authorName: users.name,
          authorEmail: users.email,
        })
        .from(comments)
        .leftJoin(recipes, eq(comments.recipeId, recipes.id))
        .leftJoin(places, eq(comments.placeId, places.id))
        .leftJoin(users, eq(comments.userId, users.id))
        .orderBy(desc(comments.createdAt))
        .limit(300);
    }),
  }),

  // ─── Обратная связь ───
  feedback: router({
    create: publicProcedure
      .input(z.object({
        name: z.string().min(1),
        email: z.string().email(),
        topic: z.string(),
        message: z.string().min(1),
        userId: z.number().optional(),
      }))
      .mutation(async ({ input }) => {
        await db.insert(feedback).values({
          name: input.name,
          email: input.email,
          topic: input.topic,
          message: input.message,
          userId: input.userId,
          status: "new",
        });
        const topicLabels: Record<string, string> = {
          general: "Общий вопрос",
          recipe: "Рецепт / Ошибка",
          bug: "Баг на сайте",
          feature: "Предложение",
          place: "Добавить заведение",
          account_deletion: "Удаление аккаунта",
          other: "Другое",
        };
        await notifyAdmin(
          `📩 Новое обращение — ${topicLabels[input.topic] ?? input.topic}`,
          `<div style="font-family: sans-serif; max-width: 480px;">
            <h2>📩 Новое обращение с сайта</h2>
            <p><b>От:</b> ${input.name} (${input.email})</p>
            <p><b>Тема:</b> ${topicLabels[input.topic] ?? input.topic}</p>
            <hr/>
            <p>${input.message.replace(/\n/g, "<br/>")}</p>
          </div>`
        );
        return { success: true };
      }),

    list: adminProcedure.query(async () => {
      return db.select().from(feedback).orderBy(desc(feedback.createdAt));
    }),

    setStatus: adminProcedure
      .input(z.object({ id: z.number(), status: z.enum(["new", "read", "replied", "archived"]) }))
      .mutation(async ({ input }) => {
        await db.update(feedback).set({ status: input.status }).where(eq(feedback.id, input.id));
        return { success: true };
      }),

    /* ── Удалить обращение насовсем (спам, тестовые сообщения) ── */
    delete: adminProcedure
      .input(z.object({ id: z.number() }))
      .mutation(async ({ input }) => {
        await db.delete(feedback).where(eq(feedback.id, input.id));
        return { success: true };
      }),

    /* ── Мои обращения (для личного кабинета — блок "Мои вопросы") ── */
    myFeedback: authedProcedure.query(async ({ ctx }) => {
      return db.select().from(feedback).where(eq(feedback.userId, ctx.userId)).orderBy(desc(feedback.createdAt));
    }),

    /* ── Ответить на обращение (админ) ── */
    reply: adminProcedure
      .input(z.object({ id: z.number(), answer: z.string().min(1) }))
      .mutation(async ({ input }) => {
        const rows = await db.select().from(feedback).where(eq(feedback.id, input.id));
        const row = rows[0];
        if (!row) throw new Error("Обращение не найдено");

        await db.update(feedback).set({ answer: input.answer, answeredAt: new Date(), status: "replied" }).where(eq(feedback.id, input.id));

        const topicLabels: Record<string, string> = {
          general: "Общий вопрос",
          recipe: "Рецепт / Ошибка",
          bug: "Баг на сайте",
          feature: "Предложение",
          place: "Добавить заведение",
          account_deletion: "Удаление аккаунта",
          other: "Другое",
        };
        await sendEmail({
          to: row.email,
          subject: `Ответ на ваше обращение — ${topicLabels[row.topic] ?? row.topic}`,
          html: `<div style="font-family: sans-serif; max-width: 480px;">
            <h2>Ответ на ваше обращение</h2>
            <p><b>Ваш вопрос:</b></p>
            <p style="color:#555;">${row.message.replace(/\n/g, "<br/>")}</p>
            <hr/>
            <p><b>Ответ:</b></p>
            <p>${input.answer.replace(/\n/g, "<br/>")}</p>
          </div>`,
        });

        return { success: true };
      }),
  }),

  // ─── Места (барная карта) ───
  place: placeRouter,
  labelExample: labelExampleRouter,
  labelBeforeAfter: labelBeforeAfterRouter,
  labelOccasion: labelOccasionRouter,
  placeSubmission: placeSubmissionRouter,

  // ─── Избранное ───
  favorites: favoritesRouter,

  // ─── Консультация ИИ по рецепту ───
  recipeConsult: recipeConsultRouter,

  // ─── История диалогов с ИИ — для личного кабинета (последние 10, все фичи вместе) ───
  aiConversation: router({
    listRecent: authedProcedure.query(async ({ ctx }) => {
      return listRecentConversations(ctx.userId, 10);
    }),

    /* ── Завершить диалог (кнопка или уход со страницы) — уходит в архив,
       перестаёт переоткрываться при следующем заходе. Ничего не удаляет. ── */
    finish: authedProcedure
      .input(z.object({ conversationId: z.number() }))
      .mutation(async ({ input, ctx }) => {
        await finishConversation(ctx.userId, input.conversationId);
        return { success: true };
      }),

    /* ── Возобновить архивный диалог из ЛК — снимает архивный статус,
       возвращает ссылку, куда перейти (там диалог подхватится сам). ── */
    resume: authedProcedure
      .input(z.object({ conversationId: z.number() }))
      .mutation(async ({ input, ctx }) => {
        return resumeConversation(ctx.userId, input.conversationId);
      }),
  }),

  // ─── Калькулятор вкуса с кнопками — новый, основной (требует логина, тарификация как у recipeConsult) ───
  tasteBuilder: tasteBuilderRouter,

  // ─── Прогноз настойки — старый свободнотекстовый калькулятор вкуса, оставлен как отдельный сервис ───
  tasteCalculator: tasteCalculatorRouter,

  // ─── Оценка итоговой крепости с учётом ингредиентов (ИИ, поверх точного расчёта базы) ───
  abvEstimator: abvEstimatorRouter,

  // ─── Генерация изображения этикетки (ИИ, платно, без бесплатного лимита) ───
  labelGenerator: labelGeneratorRouter,

  // ─── Трекер созревания ───
  infusion: infusionRouter,
  notify: notifyRouter,
  infusionConsult: infusionConsultRouter,
  adminStats: adminStatsRouter,
  siteSettings: siteSettingsRouter,
  newsletter: newsletterRouter,
  balance: balanceRouter,
  donation: donationRouter,

  recipeParser: recipeParserRouter,
  distillerConsult: distillerConsultRouter,
  placeParser: placeParserRouter,

  labelTemplate: labelTemplateRouter,
  savedLabels: savedLabelsRouter,

  // Заявки на добавление рецептов от пользователей (форма "Добавить свой рецепт"
  // на /recipes) + их модерация в админке. Раньше здесь была заглушка, которая
  // всегда возвращала пустой список, — вкладка "Модерация" в админке существовала,
  // но ничего не показывала, а отправленные пользователями рецепты нигде не
  // сохранялись видимым образом (хотя таблица в базе честно писалась).
  submission: submissionRouter,
});

export type AppRouter = typeof appRouter;
