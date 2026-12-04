import { TRPCError } from "@trpc/server";
import { and, eq, gte, inArray, notInArray, sql } from "drizzle-orm";
import { getDb } from "../queries/connection";
import { aiUsage, transactions, users } from "@db/schema";

/**
 * Политика ИИ-запросов «Ай, настойка»:
 * - Неавторизованным полные советы недоступны (проверяется на уровне authedQuery) —
 *   регистрация и есть «плата» за них.
 * - Текстовые советы БЕСПЛАТНЫ для зарегистрированных, но не больше AI_DAILY_LIMIT
 *   за скользящие 24 часа: защита от ботов и злоупотреблений (запрос стоит копейки,
 *   но без потолка им могут воспользоваться).
 * - Платными остаются только изображения (этикетки), см. ниже; первая этикетка
 *   нового пользователя — подарок.
 */
export const AI_DAILY_LIMIT = 20;
// Раньше текстовый совет стоил 2 ₽; оставлено для совместимости с balanceRouter.
export const AI_REQUEST_COST_KOPECKS = 0;

// Запросы, которые НЕ входят в суточный лимит советов: картинки считаются отдельно,
// подсказки сюжетов и админские парсеры — со своими ограничениями.
const NON_ADVICE_TYPES = [
  "label_image", "label_revision", "label_photo_edit", "label_ideas",
  "recipe_parser", "recipe_parser_image", "place_parser",
];
// Запросы, которые считаются «этикеткой» для подарочной первой генерации.
const LABEL_GENERATION_TYPES = ["label_image", "label_photo_edit"];

/* Генерация изображений (этикетки) — заметно дороже текстового запроса, поэтому
   платная; бесплатна только ПЕРВАЯ этикетка пользователя (см. isFirstLabelFree) —
   чтобы увидеть «вау»-функцию до оплаты. Дальше списывается с баланса.
   10 ₽ — по реальному расходу на GPT Image 2 (252 вх + 553 исх токена ≈ 2,41 ₽
   при тарифах Timeweb на момент записи), маржа ≈ 76%. Если модель или тарифы
   изменятся — проверьте актуальный расход в панели Timeweb и поправьте константу. */
export const IMAGE_REQUEST_COST_KOPECKS = 1000; // 10 ₽

/* Доработка уже созданной этикетки: до LABEL_MAX_REVISIONS правок на одну этикетку,
   каждая стоит LABEL_REVISION_COST_KOPECKS. Дешевле новой генерации: модель правит
   готовую картинку, а не рисует с нуля. Бесплатного лимита нет — как и у самой этикетки. */
export const LABEL_REVISION_COST_KOPECKS = 500; // 5 ₽
export const LABEL_MAX_REVISIONS = 3;

export type AiCharge = { wasFree: boolean; costKopecks: number };

/** Сколько полных советов пользователь уже получил за последние 24 часа. */
async function adviceUsedLast24h(userId: number): Promise<number> {
  const db = getDb();
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const [row] = await db
    .select({ count: sql<number>`count(*)` })
    .from(aiUsage)
    .where(
      and(
        eq(aiUsage.userId, userId),
        eq(aiUsage.failed, 0),
        gte(aiUsage.createdAt, since),
        notInArray(aiUsage.requestType, NON_ADVICE_TYPES)
      )
    );
  return Number(row?.count ?? 0);
}

/**
 * Проверяет суточный лимит советов. Деньги и бесплатные «пачки» больше не
 * списываются: возвращает нулевое списание, сама запись о запросе делается
 * позже через logAiUsage (по ней и считается лимит; неудачные попытки в него
 * не входят). Вызывать ДО обращения к ИИ-провайдеру.
 */
export async function chargeAiRequest(userId: number): Promise<AiCharge> {
  const used = await adviceUsedLast24h(userId);
  if (used >= AI_DAILY_LIMIT) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: `Лимит советов на сегодня исчерпан: не больше ${AI_DAILY_LIMIT} в сутки. Загляните завтра.`,
    });
  }
  return { wasFree: true, costKopecks: 0 };
}

/**
 * То же самое, что chargeAiRequest, но без бесплатного лимита — только баланс,
 * фиксированная стоимость IMAGE_REQUEST_COST_KOPECKS. Используется для генерации
 * изображений (этикетки), где операция заметно дороже обычного текстового запроса.
 */
export async function chargeImageRequest(userId: number): Promise<AiCharge> {
  // Первая этикетка — подарок: показать «вау»-функцию до оплаты.
  if (await isFirstLabelFree(userId)) return { wasFree: true, costKopecks: 0 };
  return chargeFromBalance(
    userId,
    IMAGE_REQUEST_COST_KOPECKS,
    "image_request",
    `Для генерации изображения нужно минимум ${IMAGE_REQUEST_COST_KOPECKS / 100} ₽ на балансе (бесплатных генераций нет — эта операция дороже обычного запроса). Пополните баланс в личном кабинете.`
  );
}

/** Была ли у пользователя хоть одна успешная генерация этикетки (платная или нет). */
async function isFirstLabelFree(userId: number): Promise<boolean> {
  const db = getDb();
  const [row] = await db
    .select({ count: sql<number>`count(*)` })
    .from(aiUsage)
    .where(and(eq(aiUsage.userId, userId), eq(aiUsage.failed, 0), inArray(aiUsage.requestType, LABEL_GENERATION_TYPES)));
  return Number(row?.count ?? 0) === 0;
}

/** Списание за одну правку готовой этикетки — только с баланса, без бесплатного лимита. */
export async function chargeLabelRevision(userId: number): Promise<AiCharge> {
  return chargeFromBalance(
    userId,
    LABEL_REVISION_COST_KOPECKS,
    "label_revision",
    `Для правки этикетки нужно минимум ${LABEL_REVISION_COST_KOPECKS / 100} ₽ на балансе. Пополните баланс в личном кабинете.`
  );
}

/* Общая часть: атомарный условный UPDATE баланса (см. пояснение у chargeAiRequest)
   + запись в историю операций. Отказ — понятное сообщение, а не «внутренняя ошибка». */
async function chargeFromBalance(
  userId: number,
  costKopecks: number,
  reason: string,
  insufficientMessage: string
): Promise<AiCharge> {
  const db = getDb();

  const [balanceResult] = await db
    .update(users)
    .set({ balanceKopecks: sql`${users.balanceKopecks} - ${costKopecks}` })
    .where(and(eq(users.id, userId), gte(users.balanceKopecks, costKopecks)));

  if (balanceResult.affectedRows > 0) {
    const [user] = await db.select({ balanceKopecks: users.balanceKopecks }).from(users).where(eq(users.id, userId));
    await db.insert(transactions).values({
      userId,
      type: "debit",
      amountKopecks: -costKopecks,
      balanceAfter: user?.balanceKopecks ?? 0,
      meta: { reason },
    });
    return { wasFree: false, costKopecks };
  }

  throw new TRPCError({ code: "FORBIDDEN", message: insufficientMessage });
}

/**
 * Откатывает списание, если сам вызов ИИ-провайдера не удался (таймаут,
 * ошибка API и т.п.) — пользователь не должен терять деньги/бесплатный запрос
 * за ответ, который не получил. Вызывать в catch-блоке вокруг fetch к ИИ.
 */
export async function refundAiRequest(userId: number, charge: AiCharge): Promise<void> {
  const db = getDb();

  // Бесплатные запросы больше не расходуют счётчик: суточный лимит считается по
  // успешным записям в ai_usage, а неудачная попытка успешной не записывается.
  if (charge.wasFree) return;

  if (charge.costKopecks > 0) {
    await db.update(users).set({ balanceKopecks: sql`${users.balanceKopecks} + ${charge.costKopecks}` }).where(eq(users.id, userId));
    const [user] = await db.select({ balanceKopecks: users.balanceKopecks }).from(users).where(eq(users.id, userId));
    await db.insert(transactions).values({
      userId,
      type: "refund",
      amountKopecks: charge.costKopecks,
      balanceAfter: user?.balanceKopecks ?? 0,
      meta: { reason: "ai_request_failed" },
    });
  }
}

/** Пишет запись в историю ИИ-запросов (для личного кабинета и статистики). */
export async function logAiUsage(params: {
  userId: number;
  requestType: string;
  tokensUsed: number;
  charge: AiCharge;
  modelUsed?: string;
  usedFallback?: boolean;
}): Promise<void> {
  const db = getDb();
  await db.insert(aiUsage).values({
    userId: params.userId,
    requestType: params.requestType,
    tokensUsed: params.tokensUsed,
    costKopecks: params.charge.costKopecks,
    wasFree: params.charge.wasFree ? 1 : 0,
    modelUsed: params.modelUsed ?? null,
    usedFallback: params.usedFallback ? 1 : 0,
  });
}

/**
 * Записывает неудачную попытку (провайдер вернул ошибку) — списание к этому
 * моменту уже отменено через refundAiRequest, здесь только для статистики/
 * индикатора доступности в админке (см. adminStatsRouter.ts → imageHealth).
 */
export async function logAiFailure(params: { userId: number; requestType: string }): Promise<void> {
  const db = getDb();
  await db.insert(aiUsage).values({
    userId: params.userId,
    requestType: params.requestType,
    tokensUsed: 0,
    costKopecks: 0,
    wasFree: 1,
    failed: 1,
  });
}

/** Текущее состояние доступа пользователя — для эндпоинта checkLimit и личного кабинета.
 *  freeRequestsLeft сохранено как имя поля для интерфейса: теперь это остаток советов на сутки. */
export async function getAiAccessState(userId: number) {
  const db = getDb();
  const [user] = await db.select({ balanceKopecks: users.balanceKopecks }).from(users).where(eq(users.id, userId));
  const used = await adviceUsedLast24h(userId);
  const left = Math.max(0, AI_DAILY_LIMIT - used);

  return {
    freeRequestsLeft: left,
    dailyLimit: AI_DAILY_LIMIT,
    balanceKopecks: user?.balanceKopecks ?? 0,
    costKopecks: AI_REQUEST_COST_KOPECKS,
    allowed: left > 0,
  };
}

/** То же самое, но для генерации изображений — без бесплатного лимита. */
export async function getImageAccessState(userId: number) {
  const db = getDb();
  const [user] = await db.select({ balanceKopecks: users.balanceKopecks }).from(users).where(eq(users.id, userId));

  const balanceKopecks = user?.balanceKopecks ?? 0;
  const firstFree = await isFirstLabelFree(userId);

  return {
    balanceKopecks,
    costKopecks: IMAGE_REQUEST_COST_KOPECKS,
    firstFree,
    allowed: firstFree || balanceKopecks >= IMAGE_REQUEST_COST_KOPECKS,
    // Правка готовой этикетки — своя цена и свой порог баланса
    revisionCostKopecks: LABEL_REVISION_COST_KOPECKS,
    canRevise: balanceKopecks >= LABEL_REVISION_COST_KOPECKS,
    maxRevisions: LABEL_MAX_REVISIONS,
  };
}
