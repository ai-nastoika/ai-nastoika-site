import { z } from "zod";
import { createRouter, publicQuery, editorQuery } from "./middleware";
import { getDb } from "./queries/connection";
import { recipes, recipeIngredients, recipeSteps, recipeTrackerStages, comments } from "@db/schema";
import { eq, sql } from "drizzle-orm";
import { normalizeText, diceCoefficient, fuzzyIngredientOverlap } from "./lib/similarity";
import { env } from "./lib/env";
import OpenAI from "openai";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { generateImage, ensureImageBase64 } from "./lib/imageClient";
import { resizeUploadIfNeeded } from "./lib/imageCompress";
import { logAiUsage, logAiFailure } from "./lib/aiAccess";

const moonshotClient = env.moonshotApiKey
  ? new OpenAI({ apiKey: env.moonshotApiKey, baseURL: "https://api.moonshot.cn/v1" })
  : null;

/* Тот же набор типов этапов, что и в самом Трекере созревания (api/infusionRouter.ts) —
   плюс add_ingredient для случаев, когда в процессе настаивания нужно что-то досыпать/долить. */
const TRACKER_STAGES_PROMPT = `Ты — эксперт по домашним настойкам. По тексту рецепта (ингредиенты + шаги приготовления)
составь план этапов для трекера созревания — календаря напоминаний пользователю.

ВАЖНО: это НЕ пересказ шагов рецепта. Один шаг рецепта в прозе может содержать несколько
отслеживаемых событий (или ни одного — если шаг чисто подготовительный, напр. "нарежьте цедру").
Твоя задача — вычленить именно ДЕЙСТВИЯ И ДАТЫ, которые нужно отследить по календарю.

Ответь ТОЛЬКО валидным JSON вида:
{
  "stages": [
    { "stageType": "pour", "title": "Поставить: залить вишню водкой", "dayOffset": 0 },
    { "stageType": "shake", "title": "Взболтать", "dayOffset": 3, "repeatEveryDays": 3 },
    { "stageType": "add_ingredient", "title": "Добавить сироп", "dayOffset": 14 },
    { "stageType": "rest", "title": "Дать отстояться", "dayOffset": 14 },
    { "stageType": "strain", "title": "Процедить и разлить", "dayOffset": 21 },
    { "stageType": "taste", "title": "Дегустация", "dayOffset": 25 }
  ]
}

Правила:
- stageType — одно из: pour (поставить/залить), shake (взболтать/помешать), strain (слить/процедить/разлить),
  rest (дать отстояться без действий), taste (дегустация), add_ingredient (досыпать/долить что-то в процессе),
  custom (любое другое разовое действие).
- dayOffset — день от даты старта настойки (0 = день заливки), считая по срокам, упомянутым в тексте.
- repeatEveryDays — указывай ТОЛЬКО если в тексте явно сказано про периодическое действие
  ("встряхивайте каждые 2-3 дня", "ежедневно помешивайте" и т.п.). Для разовых действий не указывай это поле.
- Всегда начинай с этапа pour на dayOffset=0.
- Всегда заканчивай этапом taste на последнем дне.
- Не выдумывай сроки, которых нет в тексте и которые нельзя разумно вывести из контекста рецепта.
- Обычно 4-7 этапов достаточно.`;

// Колонка featured хранится как int (0/1) — как и другие "булевы" поля в этой
// БД (см. users.isDonor, infusionStages.notifyEnabled) — на границе API удобнее boolean.
const boolToDb = (b: boolean) => (b ? 1 : 0);

/* ── Картинка рецепта (hero) через ИИ ──
   Модель по умолчанию — FLUX.2 [klein] 9B (проверена вручную, ~2 ₽ за картинку,
   тот же ключ AI_API_KEY и тот же адрес images/generations). Можно заменить
   переменной AI_RECIPE_IMAGE_MODEL без правки кода.
   Размер — AI_RECIPE_IMAGE_SIZE (по умолчанию 1536x1024, альбомный, как у шапки). */
// Реквизит и закуска по категории (помещение выбирается отдельно, см. AMBIENCES)
const RECIPE_IMAGE_SCENES: Record<string, string> = {
  berry: "fresh berries and mint leaves on the table, a plate with cheese and crackers",
  fruit: "ripe fruit in a wicker basket, a plate with cheese and fruit slices",
  citrus: "halved citrus fruits and zest, a plate of light canapes with smoked fish",
  herbal: "bunches of dried herbs and a mortar, a board with pickles and rye bread with salo",
  spiced: "cinnamon sticks, star anise and peppercorns, a plate of meat appetizers and pickles",
  bitter: "bitter herbs and roots, dark bread with sausage and mustard",
  sweet: "a plate of pastries and sweets",
  honey: "a honeycomb and a jar of honey, nuts, bread with butter",
  coffee: "coffee beans, dark chocolate and biscotti on a plate",
  floral: "fresh flowers in a small vase, small cakes and fruit",
  nut: "walnuts and hazelnuts in shells, a cheese board with dried fruit",
  root: "fresh roots, dark bread, salted lard and pickled cucumbers",
  chocolate: "chocolate pieces and cocoa, an elegant dessert plate",
  vegetable: "fresh vegetables and herbs, pickles, rye bread and salo",
};

// Изящные сосуды — подбираются по названию, чтобы рецепты не выглядели одинаково
const BOTTLES = [
  "an elegant tall slender bottle with a long neck and a cork stopper",
  "an elegant crystal decanter with a faceted glass stopper",
  "a graceful carafe with a curved silhouette and a thin neck",
  "a refined vintage glass bottle with a swing-top stopper and soft curves",
  "a slim elegant bottle with a rounded shoulder and a wooden stopper",
  "a classic glass decanter with a tall tapered stopper",
];

// Помещения и освещение — тоже зависят от названия
const AMBIENCES = [
  "a sunlit rustic country kitchen with windows in the background",
  "a garden terrace at golden hour with blurred greenery behind",
  "a cozy living room in the evening with a fireplace and soft lamp light in the background",
  "a dark moody loft bar with shelves of bottles softly blurred behind",
  "a wooden veranda of a country house, lake and trees blurred in the distance",
  "an old stone cellar with oak barrels and candlelight in the background",
  "a bright Scandinavian dining room with a large window and linen curtains",
  "a village hut interior with a ceramic stove and embroidered towels in the background",
];

function hashString(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
  return h;
}

function buildRecipeImagePrompt(input: { title: string; category?: string; categoryLabel?: string; subtitle?: string; ingredients: string[] }): string {
  const props = RECIPE_IMAGE_SCENES[input.category ?? ""] ?? "a plate with a fitting appetizer";
  const h = hashString(input.title);
  const bottle = BOTTLES[h % BOTTLES.length];
  const ambience = AMBIENCES[Math.floor(h / 7) % AMBIENCES.length];
  const ing = input.ingredients.filter(Boolean).slice(0, 6).join(", ");
  return [
    `Professional food and drink photography, wide landscape shot taken from a distance: ${bottle} of homemade ${input.categoryLabel || "infused"} spirit "${input.title}" standing on a table,`,
    "Right next to the bottle on the table stand exactly two small elegant glasses (two shot glasses / rummers) filled with the drink, placed directly on the tabletop beside the bottle, not on a plate; separately, a plate with an appetizer that pairs well with this drink.",
    "The drink inside the bottle and the glass is a clear, perfectly strained liquid, uniform colour, with absolutely nothing floating or sitting inside: no berries, no fruit, no herbs, no spices, no sediment.",
    ing ? `The colour of the liquid suits these ingredients: ${ing}. A few of these fresh ingredients may lie on the table beside the bottle as decoration, never inside the bottle or glass.` : "",
    input.subtitle ? `Mood: ${input.subtitle}.` : "",
    `On the table: ${props}.`,
    `Setting, clearly visible in the background with depth: ${ambience}.`,
    "The bottle is not too close to the camera: show the whole table and a lot of the surrounding space with soft background blur. Natural atmospheric light, realistic, high detail, appetizing.",
    "The bottle and the glasses are completely plain and clean: no labels, no stickers, no inscriptions, no writing, no logos or embossed lettering on the bottle, stopper or glasses. No text or letters anywhere in the image, no people, no watermark.",
  ].filter(Boolean).join(" ");
}

export const recipeRouter = createRouter({
  list: publicQuery.query(async () => {
    const db = getDb();
    const rows = await db.query.recipes.findMany({
      orderBy: (recipes, { desc }) => [desc(recipes.createdAt)],
      with: { ingredients: true },
    });
    // Число положительных отзывов (зелёная рюмка) — для сортировки "По рейтингу"
    const pos = await db
      .select({ recipeId: comments.recipeId, n: sql<number>`count(*)` })
      .from(comments)
      .where(sql`${comments.rating} = 'green' and ${comments.recipeId} is not null`)
      .groupBy(comments.recipeId);
    const posMap = new Map(pos.map((p) => [Number(p.recipeId), Number(p.n)]));
    return rows.map((r) => ({ ...r, positiveReviews: posMap.get(Number(r.id)) ?? 0 }));
  }),

  /* Генерация картинки рецепта (только редактор/админ): сохраняем файл в
     /uploads/recipes и возвращаем путь — в форме он подставляется в heroImage,
     рецепт сохраняется обычной кнопкой. Бесплатно для пользователя (админский инструмент). */
  generateImage: editorQuery
    .input(z.object({
      title: z.string().min(2).max(200),
      category: z.string().max(50).optional(),
      categoryLabel: z.string().max(100).optional(),
      subtitle: z.string().max(300).optional(),
      ingredients: z.array(z.string().max(120)).max(40).default([]),
    }))
    .mutation(async ({ input, ctx }) => {
      const prompt = buildRecipeImagePrompt(input);
      const model = process.env.AI_RECIPE_IMAGE_MODEL || "black_forest_labs/flux-2-klein-9b";
      const size = process.env.AI_RECIPE_IMAGE_SIZE || "1536x1024";
      try {
        const img = await generateImage(prompt, size, { model, sendQuality: false });
        const b64 = await ensureImageBase64(img);
        const out = await resizeUploadIfNeeded(Buffer.from(b64, "base64"), "image/png", 1600);
        const dir = path.resolve(import.meta.dirname, "..", "uploads", "recipes");
        fs.mkdirSync(dir, { recursive: true });
        const ext = out.mimeType === "image/png" ? ".png" : out.mimeType === "image/webp" ? ".webp" : ".jpg";
        const fileName = `recipe-ai-${crypto.randomBytes(8).toString("hex")}${ext}`;
        fs.writeFileSync(path.join(dir, fileName), out.buffer);
        await logAiUsage({
          userId: ctx.user.id,
          requestType: "recipe_parser_image",
          tokensUsed: 0,
          charge: { wasFree: true, costKopecks: 0 },
          modelUsed: model,
          usedFallback: false,
        });
        return { path: `/uploads/recipes/${fileName}` };
      } catch (err) {
        await logAiFailure({ userId: ctx.user.id, requestType: "recipe_parser_image" });
        throw new Error(err instanceof Error ? err.message : "Не удалось сгенерировать картинку");
      }
    }),

  /* Счётчик просмотров рецепта — зовётся из браузера при открытии страницы
     (роботы JS не исполняют), повтор в одной вкладке отсекается на клиенте. */
  view: publicQuery
    .input(z.object({ slug: z.string().max(100) }))
    .mutation(async ({ input }) => {
      const db = getDb();
      await db.update(recipes).set({ views: sql`${recipes.views} + 1` }).where(eq(recipes.slug, input.slug));
      return { ok: true };
    }),

  bySlug: publicQuery
    .input(z.object({ slug: z.string() }))
    .query(async ({ input }) => {
      const db = getDb();
      const recipe = await db.query.recipes.findFirst({
        where: eq(recipes.slug, input.slug),
        with: {
          ingredients: true,
          steps: true,
          comments: true,
        },
      });
      return recipe ?? null;
    }),

  byCategory: publicQuery
    .input(z.object({ category: z.string() }))
    .query(async ({ input }) => {
      const db = getDb();
      return db.query.recipes.findMany({
        where: eq(recipes.category, input.category),
      });
    }),

  /* ── Полные данные рецепта для редактора в админке (включая trackerStages,
     которые не показываются на публичной странице рецепта и не отдаются через bySlug) ── */
  bySlugAdmin: editorQuery
    .input(z.object({ slug: z.string() }))
    .query(async ({ input }) => {
      const db = getDb();
      const recipe = await db.query.recipes.findFirst({
        where: eq(recipes.slug, input.slug),
        with: { ingredients: true, steps: true, trackerStages: true },
      });
      return recipe ?? null;
    }),

  /* ── Проверка на дубликаты: похожесть названия + категория + пересечение ингредиентов.
     Способ приготовления НЕ сравнивается алгоритмически — это решает человек,
     здесь только подсвечиваются кандидаты для сравнения. ── */
  checkDuplicates: publicQuery
    .input(
      z.object({
        title: z.string().min(1),
        category: z.string().optional(),
        ingredients: z.array(z.string()).optional(),
        excludeId: z.number().optional(),
      })
    )
    .query(async ({ input }) => {
      const db = getDb();
      const all = await db.query.recipes.findMany({ with: { ingredients: true } });
      const candidateTitle = normalizeText(input.title);
      const candidateIngredients = input.ingredients ?? [];

      const scored = all
        .filter((r) => r.id !== input.excludeId)
        .map((r) => {
          const titleSim = diceCoefficient(candidateTitle, normalizeText(r.title));
          const categoryMatch = input.category && r.category === input.category ? 1 : 0;
          const existingIngredientNames = (r.ingredients ?? []).map((i: { name: string }) => i.name);
          const ingOverlap = fuzzyIngredientOverlap(candidateIngredients, existingIngredientNames);
          const score = titleSim * 0.4 + categoryMatch * 0.2 + ingOverlap * 0.4;
          return { recipe: r, score, ingOverlap };
        })
        .filter((r) => r.score > 0.3)
        .sort((a, b) => b.score - a.score)
        .slice(0, 5);

      return scored.map((r) => ({
        id: r.recipe.id,
        slug: r.recipe.slug,
        title: r.recipe.title,
        category: r.recipe.category,
        heroImage: r.recipe.heroImage,
        score: Math.round(r.score * 100),
        ingredientOverlapPercent: Math.round(r.ingOverlap * 100),
      }));
    }),

  // Тот же изъян, что у upsert выше — удалить любой рецепт мог кто угодно
  // без авторизации. Используется только из админки.
  delete: editorQuery
    .input(z.object({ id: z.number() }))
    .mutation(async ({ input }) => {
      const db = getDb();
      await db.delete(recipeIngredients).where(eq(recipeIngredients.recipeId, input.id));
      await db.delete(recipeSteps).where(eq(recipeSteps.recipeId, input.id));
      await db.delete(recipes).where(eq(recipes.id, input.id));
      return { success: true };
    }),

  // Раньше был publicQuery — любой человек в интернете без входа в аккаунт мог
  // создать или отредактировать (по id) ЛЮБОЙ рецепт на сайте. Обычные
  // пользователи предлагают рецепты через отдельный промодерированный поток
  // (submission.create/submit, см. AddRecipeForm.tsx) — этот эндпоинт вызывается
  // только из админки (AdminPage.tsx), так что editorQuery (admin+редактор) ничего не ломает.
  upsert: editorQuery
    .input(
      z.object({
        id: z.number().optional(),
        slug: z.string().min(1),
        title: z.string().min(1),
        subtitle: z.string().optional(),
        category: z.string().min(1),
        categoryLabel: z.string().optional(),
        heroImage: z.string().optional(),
        abv: z.string().optional(),
        time: z.string().optional(),
        difficulty: z.string().optional(),
        rating: z.string().optional(),
        reviews: z.number().optional(),
        year: z.string().optional(),
        origin: z.string().optional(),
        historyTitle: z.string().optional(),
        historyText: z.string().optional(),
        tastingColor: z.string().optional(),
        tastingDescription: z.string().optional(),
        tastingPairing: z.array(z.string()).optional(),
        tastingTemp: z.string().optional(),
        tastingGlass: z.string().optional(),
        sweet: z.number().optional(),
        sour: z.number().optional(),
        bitter: z.number().optional(),
        spicy: z.number().optional(),
        fruity: z.number().optional(),
        herbal: z.number().optional(),
        tips: z.array(z.string()).optional(),
        authorName: z.string().optional(),
        authorDate: z.string().optional(),
        featured: z.boolean().optional(),
        ingredients: z.array(
          z.object({
            name: z.string().min(1),
            amount: z.string().optional(),
            note: z.string().optional(),
          })
        ).optional(),
        steps: z.array(
          z.object({
            stepNum: z.number(),
            title: z.string().optional(),
            text: z.string().min(1),
          })
        ).optional(),
        trackerStages: z.array(
          z.object({
            stageType: z.enum(["pour", "shake", "strain", "rest", "taste", "add_ingredient", "custom"]),
            title: z.string().min(1).max(300),
            dayOffset: z.number().min(0),
            repeatEveryDays: z.number().min(1).max(90).optional(),
          })
        ).optional(),
      })
    )
    .mutation(async ({ input }) => {
      const db = getDb();
      const { id, ingredients, steps, trackerStages, featured, ...rest } = input;
      // featured — boolean на границе API, number (0/1) в колонке БД.
      // Если не передан явно (частичное редактирование) — не трогаем поле.
      const data = featured !== undefined ? { ...rest, featured: boolToDb(featured) } : rest;

      let recipeId: number;

      if (id) {
        await db.update(recipes).set(data).where(eq(recipes.id, id));
        recipeId = id;
        await db.delete(recipeIngredients).where(eq(recipeIngredients.recipeId, id));
        await db.delete(recipeSteps).where(eq(recipeSteps.recipeId, id));
        if (trackerStages) {
          await db.delete(recipeTrackerStages).where(eq(recipeTrackerStages.recipeId, id));
        }
      } else {
        const [{ id: newId }] = await db.insert(recipes).values(data).$returningId();
        recipeId = newId;
      }

      if (ingredients && ingredients.length > 0) {
        await db.insert(recipeIngredients).values(
          ingredients.map((ing, i) => ({ ...ing, recipeId, sortOrder: i }))
        );
      }

      if (steps && steps.length > 0) {
        await db.insert(recipeSteps).values(
          steps.map((s, i) => ({ ...s, recipeId, sortOrder: i }))
        );
      }

      if (trackerStages && trackerStages.length > 0) {
        await db.insert(recipeTrackerStages).values(
          trackerStages.map((s, i) => ({ ...s, recipeId, sortOrder: i }))
        );
      }

      const recipe = await db.query.recipes.findFirst({
        where: eq(recipes.id, recipeId),
        with: { ingredients: true, steps: true, trackerStages: true },
      });
      return recipe;
    }),

  /* ── Рецепты, у которых ещё нет разметки для трекера (для массовой ИИ-обработки) ── */
  listWithoutTrackerStages: editorQuery.query(async () => {
    const db = getDb();
    const all = await db.query.recipes.findMany({ with: { trackerStages: true } });
    return all.filter((r) => r.trackerStages.length === 0).map((r) => ({ id: r.id, title: r.title }));
  }),

  /* ── Разметить этапы трекера через ИИ (для существующих рецептов без разметки) ── */
  generateTrackerStagesAI: editorQuery
    .input(z.object({ recipeId: z.number() }))
    .mutation(async ({ input }) => {
      const db = getDb();
      const recipe = await db.query.recipes.findFirst({
        where: eq(recipes.id, input.recipeId),
        with: { ingredients: true, steps: true },
      });
      if (!recipe) throw new Error("Рецепт не найден");
      if (!moonshotClient) throw new Error("MOONSHOT_API_KEY не настроен на сервере");

      const ingredientsText = recipe.ingredients.map((i) => `${i.name} ${i.amount ?? ""}`).join(", ");
      const stepsText = recipe.steps.map((s) => `${s.stepNum}. ${s.title ?? ""}: ${s.text}`).join("\n");

      const completion = await moonshotClient.chat.completions.create({
        model: "moonshot-v1-8k",
        messages: [
          { role: "system", content: TRACKER_STAGES_PROMPT },
          { role: "user", content: `Рецепт: ${recipe.title}\nИнгредиенты: ${ingredientsText}\nШаги:\n${stepsText}` },
        ],
        temperature: 0.4,
        response_format: { type: "json_object" },
      });

      const raw = completion.choices[0]?.message?.content ?? "{}";
      const parsed = JSON.parse(raw) as { stages: { stageType: string; title: string; dayOffset: number; repeatEveryDays?: number }[] };
      const stages = parsed.stages ?? [];

      await db.delete(recipeTrackerStages).where(eq(recipeTrackerStages.recipeId, input.recipeId));
      if (stages.length > 0) {
        await db.insert(recipeTrackerStages).values(
          stages.map((s, i) => ({
            recipeId: input.recipeId,
            stageType: s.stageType,
            title: s.title,
            dayOffset: s.dayOffset,
            repeatEveryDays: s.repeatEveryDays,
            sortOrder: i,
          }))
        );
      }

      return { stages };
    }),
});
