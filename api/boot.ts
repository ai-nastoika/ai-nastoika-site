import { Hono } from "hono";
import { serve } from "@hono/node-server";
import { cors } from "hono/cors";
import { compress } from "hono/compress";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { appRouter } from "./router";
import { seedAdmin } from "./trpc";
import { createContext } from "./context";
import { startWebsiteCheckCron } from "./lib/websiteChecker";
import { startTrackerReminderCron } from "./lib/trackerReminders";
import { isTelegramConfigured, registerTelegramWebhook, telegramUsesPolling, telegramWebhookSecret } from "./lib/telegram";
import { startTelegramPolling } from "./lib/telegramPolling";
import { handleTelegramUpdate } from "./lib/telegramBot";
import { timingSafeEqual } from "node:crypto";
import { creditTopup, recordDonation } from "./lib/balance";
import { fetchPaymentStatus } from "./lib/payments";
import { editImage, buildPhotoEditPrompt, ensureImageBase64 } from "./lib/imageClient";
import { compressImageIfNeeded, cropToOrientation, resizeUploadIfNeeded } from "./lib/imageCompress";

// Расширение файла по РЕЗУЛЬТАТУ сжатия (resizeUploadIfNeeded может превратить PNG
// в JPEG, если реальной прозрачности не было, — см. imageCompress.ts), а не по тому,
// что прислал браузер. Иначе Content-Type при отдаче файла разъедется с байтами.
function extForMime(mimeType: string): string {
  return mimeType === "image/png" ? ".png" : mimeType === "image/webp" ? ".webp" : ".jpg";
}
import { recordVisit } from "./lib/visitCounter";
import { isHolidayHeroOn } from "./lib/siteSettings";
import { setOptout, verifyUnsubscribeToken } from "./lib/newsletter";
import { chargeImageRequest, refundAiRequest, logAiUsage, logAiFailure, LABEL_MAX_REVISIONS } from "./lib/aiAccess";
import { jwtVerify } from "jose";
import { getDb } from "./queries/connection";
import { users, generatedLabels, recipes, recipeIngredients, recipeSteps, places } from "@db/schema";
import { env } from "./lib/env";
import { JWT_SECRET } from "./lib/jwtSecret";
import { checkRateLimit, getClientIp } from "./lib/rateLimit";
import { eq, desc } from "drizzle-orm";
import { findOccasion, OCCASIONS, COMMON_FAQ } from "./lib/labelOccasions";
import { injectBody, renderOccasionHtml, renderRecipeHtml, renderPlaceHtml, renderHomeHtml, renderRecipesCatalogHtml, renderBarmapHtml } from "./lib/seoHtml";
import fs from "fs";
import path from "path";
import crypto from "crypto";

const __dirname = import.meta.dirname;
// Переводит человеческое "3 недели" / "45 минут" / "2 месяца" в формат ISO 8601
// (P3W / PT45M / P2M), который требует Schema.org для cookTime — без этого
// поле пришлось бы оставить пустым, а Google ругается именно на его отсутствие.
// Возвращает undefined, если формат не распознан (лучше пропустить поле,
// чем отдать поисковику мусор).
function parseDurationToISO8601(input: string | null | undefined): string | undefined {
  if (!input) return undefined;
  const m = input.match(/(\d+)\s*[-–]?\s*(\d+)?\s*(минут|мин|час|ч\.?|день|дня|дней|дн\.?|недел|месяц)/i);
  if (!m) return undefined;
  // Если указан диапазон ("20-30 минут") — берём большее число, это ближе
  // к реальной длительности готовки, чем оптимистичный минимум.
  const n = Number(m[2] || m[1]);
  const unit = m[3].toLowerCase();
  if (unit.startsWith("минут") || unit.startsWith("мин")) return `PT${n}M`;
  if (unit.startsWith("час") || unit.startsWith("ч")) return `PT${n}H`;
  if (unit.startsWith("недел")) return `P${n}W`;
  if (unit.startsWith("месяц")) return `P${n}M`;
  return `P${n}D`; // день/дня/дней
}

const distPath = path.resolve(__dirname, "..", "dist");

// Подменяет статичные title/description/OG-теги в собранном index.html на
// реальные данные конкретной страницы (рецепт, заведение) — до того, как
// до дела дойдёт JS. Полагается на то, что теги в index.html имеют именно
// такой вид (см. сам файл) — если вёрстка head поменяется, регулярки нужно
// поправить вместе с ней.
function injectMeta(
  html: string,
  meta: { title: string; description: string; url: string; image: string },
  jsonLd?: unknown
): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  let out = html
    .replace(/<title>[^<]*<\/title>/, `<title>${esc(meta.title)}</title>`)
    .replace(/<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${esc(meta.description)}" />`)
    .replace(/<link rel="canonical" href="[^"]*" \/>/, `<link rel="canonical" href="${esc(meta.url)}" />`)
    .replace(/<meta property="og:title" content="[^"]*" \/>/, `<meta property="og:title" content="${esc(meta.title)}" />`)
    .replace(/<meta property="og:description" content="[^"]*" \/>/, `<meta property="og:description" content="${esc(meta.description)}" />`)
    .replace(/<meta property="og:image" content="[^"]*" \/>/, `<meta property="og:image" content="${esc(meta.image)}" />`)
    .replace(/<meta property="og:url" content="[^"]*" \/>/, `<meta property="og:url" content="${esc(meta.url)}" />`)
    .replace(/<meta name="twitter:title" content="[^"]*" \/>/, `<meta name="twitter:title" content="${esc(meta.title)}" />`)
    .replace(/<meta name="twitter:description" content="[^"]*" \/>/, `<meta name="twitter:description" content="${esc(meta.description)}" />`)
    .replace(/<meta name="twitter:image" content="[^"]*" \/>/, `<meta name="twitter:image" content="${esc(meta.image)}" />`);
  if (jsonLd) {
    out = out.replace("</head>", `<script type="application/ld+json">${JSON.stringify(jsonLd)}</script></head>`);
  }
  return out;
}

// Заголовки и описания статичных разделов (рецепты и заведения
// обрабатываются отдельно — по данным из БД).
const STATIC_PAGE_META: Record<string, { title: string; description: string }> = {
  "/": {
    title: "Ай, настойка! — домашние настойки: рецепты, этикетки и карта баров",
    description: "Рецепты домашних настоек и наливок, калькуляторы крепости и вкуса, конструктор этикеток на бутылку и карта баров, где подают настойки.",
  },
  "/recipes": {
    title: "Рецепты домашних настоек и наливок — Ай, настойка!",
    description: "Каталог проверенных рецептов домашних настоек и наливок: ягодные, травяные, пряные и ореховые. Ингредиенты, сроки настаивания и пошаговые инструкции.",
  },
  "/tools": {
    title: "Калькуляторы для настоек: крепость, вкус, ИИ-советы — Ай, настойка!",
    description: "Онлайн-инструменты для домашнего винокура: расчёт крепости, калькулятор вкуса, «что получится, если…» и советы ИИ по рецепту.",
  },
  "/barmap": {
    title: "Карта баров с настойками — Ай, настойка!",
    description: "Бары и заведения, где подают настойки и наливки: адреса, описания и меню на карте.",
  },
  "/vinokur": {
    title: "Винокуру: дистилляция и основы настаивания — Ай, настойка!",
    description: "Практические материалы для домашнего винокура: дистилляция, выбор основы, крепость и консультация ИИ.",
  },
  "/label": {
    title: "Конструктор этикеток для настоек онлайн — Ай, настойка!",
    description: "Создайте красивую этикетку на бутылку домашней настойки за пару минут: шаблоны, генерация ИИ и печать.",
  },
  "/label/generate": {
    title: "Создать этикетку для настойки — Ай, настойка!",
    description: "Генератор этикеток для домашних настоек и наливок: название, оформление, печать или сохранение картинкой.",
  },
  "/about": {
    title: "О проекте — Ай, настойка!",
    description: "«Ай, настойка!» — сервис для любителей домашних настоек: рецепты, инструменты, этикетки и карта баров.",
  },
  "/feedback": {
    title: "Обратная связь — Ай, настойка!",
    description: "Напишите нам: предложения, вопросы и сообщения об ошибках на сайте «Ай, настойка!».",
  },
  "/rules": {
    title: "Правила сайта — Ай, настойка!",
    description: "Правила пользования сайтом «Ай, настойка!» и публикации рецептов и комментариев.",
  },
  "/privacy": {
    title: "Политика конфиденциальности — Ай, настойка!",
    description: "Как сайт «Ай, настойка!» собирает, хранит и защищает персональные данные пользователей.",
  },
  "/offer": {
    title: "Публичная оферта — Ай, настойка!",
    description: "Условия оказания платных услуг на сайте «Ай, настойка!».",
  },
};

// Адреса, которые реально существуют в приложении (см. src/App.tsx). Всё
// остальное — 404: иначе поисковик видит бесконечное число «страниц» с кодом 200.
// /recipe/:slug и /place/:slug проверяются отдельно — по базе.
const KNOWN_PATHS = new Set([
  "/", "/recipes", "/tools", "/barmap", "/vinokur", "/rules", "/privacy", "/offer", "/about",
  "/profile", "/feedback", "/admin", "/tools/parse-recipe", "/tools/parse-place",
  "/label", "/label/generate", "/login", "/reset-password",
]);

// og:image и JSON-LD требуют абсолютный адрес; в базе картинки бывают и
// относительными (/uploads/...).
function absoluteUrl(u: string): string {
  if (/^https?:\/\//i.test(u)) return u;
  return `https://ai-nastoika.ru${u.startsWith("/") ? "" : "/"}${u}`;
}

// Текст для робота на страницах-списках: главная и каталог — ссылки на все
// рецепты, барная карта — на одобренные заведения.
async function injectListingBody(html: string, staticPath: string): Promise<string> {
  if (staticPath !== "/" && staticPath !== "/recipes" && staticPath !== "/barmap") return html;
  const db = getDb();
  if (staticPath === "/barmap") {
    const list = await db
      .select({ slug: places.slug, name: places.name, city: places.city, address: places.address })
      .from(places)
      .where(eq(places.status, "approved"))
      .orderBy(places.name);
    return injectBody(html, renderBarmapHtml(list));
  }
  const list = await db
    .select({ slug: recipes.slug, title: recipes.title, subtitle: recipes.subtitle, category: recipes.categoryLabel })
    .from(recipes)
    .orderBy(desc(recipes.createdAt));
  return injectBody(html, staticPath === "/" ? renderHomeHtml(list) : renderRecipesCatalogHtml(list));
}

// Папка для загруженных картинок рецептов (вне dist — не удаляется при деплое)
const uploadsDir = path.resolve(__dirname, "..", "uploads", "recipes");
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

// Папка для шаблонов этикеток
const labelsDir = path.resolve(__dirname, "..", "uploads", "labels");
if (!fs.existsSync(labelsDir)) {
  fs.mkdirSync(labelsDir, { recursive: true });
}

// Папка для загруженных картинок заведений
const placesDir = path.resolve(__dirname, "..", "uploads", "places");
if (!fs.existsSync(placesDir)) {
  fs.mkdirSync(placesDir, { recursive: true });
}

// Папка для файлов меню заведений (PDF и/или фото страниц)
const menusDir = path.resolve(__dirname, "..", "uploads", "menus");
if (!fs.existsSync(menusDir)) {
  fs.mkdirSync(menusDir, { recursive: true });
}

// Папка для примеров сгенерированных этикеток (витрина на странице генератора)
const labelExamplesDir = path.resolve(__dirname, "..", "uploads", "label-examples");
if (!fs.existsSync(labelExamplesDir)) {
  fs.mkdirSync(labelExamplesDir, { recursive: true });
}

// Папка для фото трекера созревания (обложки настоек + фото по этапам)
const trackerDir = path.resolve(__dirname, "..", "uploads", "trackers");
if (!fs.existsSync(trackerDir)) {
  fs.mkdirSync(trackerDir, { recursive: true });
}

// Папка для аватаров пользователей
const avatarsDir = path.resolve(__dirname, "..", "uploads", "avatars");
if (!fs.existsSync(avatarsDir)) {
  fs.mkdirSync(avatarsDir, { recursive: true });
}

// Проверка прав администратора по тому же JWT, что и в api/context.ts —
// нужна здесь отдельно, т.к. это обычный Hono-роут (загрузка файла), а не tRPC.
// ПРИМЕЧАНИЕ: остальные /api/upload-* эндпоинты ниже такой проверки не имеют
// (существующая особенность, не трогаю в рамках этой задачи) — этот новый
// эндпоинт админом защищён, т.к. напрямую тратит платный ИИ-запрос.
async function requireAdmin(authHeader: string | undefined): Promise<boolean> {
  const token = authHeader?.replace("Bearer ", "");
  if (!token) return false;
  try {
    const { payload } = await jwtVerify(token, JWT_SECRET, { clockTolerance: 60 });
    const userId = payload.sub ? Number(payload.sub) : 0;
    if (!userId) return false;
    const db = getDb();
    const dbUser = await db.query.users.findFirst({ where: eq(users.id, userId) });
    return dbUser?.role === "admin";
  } catch {
    return false;
  }
}

// То же самое, но для обычного авторизованного пользователя (не только
// админа) — нужен userId для списания баланса за платную генерацию.
async function getAuthedUserId(authHeader: string | undefined): Promise<number | null> {
  const token = authHeader?.replace("Bearer ", "");
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, JWT_SECRET, { clockTolerance: 60 });
    const userId = payload.sub ? Number(payload.sub) : 0;
    return userId || null;
  } catch {
    return null;
  }
}

const app = new Hono();

// ─── Security headers ──
// CSP настроен под РЕАЛЬНО используемые внешние ресурсы (Яндекс.Карты,
// Google Fonts) — ничего лишнего не разрешено. Это единственный из этих
// заголовков, который теоретически может что-то сломать (если у Яндекс.Карт
// есть под-ресурсы с доменов, которых я не учёл, не имея возможности
// проверить визуально) — ПЕРВОЕ, что нужно проверить после деплоя: страница
// /barmap, карта должна нормально показываться и грузить точки заведений.
// Если что-то не так — открыть консоль браузера (F12), там будет понятная
// ошибка вида "Refused to load ... violates Content Security Policy
// directive", и в ней будет видно, какой домен не хватает в списке ниже.
const CSP = [
  "default-src 'self'",
  "script-src 'self' https://api-maps.yandex.ru https://yastatic.net https://mc.yandex.ru",
  // 'unsafe-inline' в style-src нужен обязательно — вся вёрстка сайта построена
  // на inline style={{...}} в React, без этого директива сломает всё оформление.
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob: https://*.maps.yandex.net https://api-maps.yandex.ru https://yastatic.net https://avatars.mds.yandex.net https://mc.yandex.ru",
  "connect-src 'self' https://api-maps.yandex.ru https://*.maps.yandex.net https://yastatic.net https://mc.yandex.ru",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join("; ");

// ─── Сжатие ответов ───
// Раньше ни приложение, ни Nginx перед ним ничего не сжимали: основной JS-бандл
// уходил ~490 КБ вместо ~140 КБ. compress() сжимает только текстовые типы
// (JS, CSS, HTML, JSON — в т.ч. ответы tRPC), картинки пропускает сам — они уже
// сжаты. Vary: Accept-Encoding — чтобы любой кеш по пути не отдал сжатую версию
// клиенту, который сжатие не понимает (middleware сам этот заголовок не ставит).
app.use("*", async (c, next) => {
  await next();
  if (c.res.headers.get("Content-Encoding")) c.res.headers.append("Vary", "Accept-Encoding");
});
app.use("*", compress());

app.use("*", async (c, next) => {
  c.header("X-Content-Type-Options", "nosniff"); // браузер не должен угадывать тип файла — против атак через подмену расширения
  c.header("X-Frame-Options", "SAMEORIGIN"); // защита от кликджекинга — сайт нельзя встроить в чужой <iframe>
  c.header("Referrer-Policy", "strict-origin-when-cross-origin");
  // geolocation НЕ блокируем — используется в "заведения рядом со мной" на барной карте
  c.header("Permissions-Policy", "camera=(), microphone=(), payment=()");
  c.header("Content-Security-Policy", CSP);
  if (env.isProduction) {
    // Требует HTTPS на сайте — если сертификата ещё нет, этот заголовок
    // безвреден (браузер его просто игнорирует по HTTP), но принудительно
    // включать редирект на HTTPS раньше, чем сертификат настроен, не стоит.
    c.header("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  await next();
});

app.use(cors({
  // Раньше было "*" — любой сайт в интернете мог делать запросы к API от лица
  // залогиненного пользователя и читать ответ. Список разрешённых доменов —
  // см. env.ts (ALLOWED_ORIGINS). В dev-режиме браузер вообще не видит эти
  // запросы как межсайтовые — Vite сам проксирует /api на бэкенд (см.
  // vite.config.ts), так что localhost сюда специально не добавляем.
  origin: env.allowedOrigins,
  allowHeaders: ["Content-Type", "Authorization"],
  allowMethods: ["GET", "POST", "OPTIONS", "PUT", "DELETE"],
}));

// ─── Общий защитный лимит на весь /api/* ──
// Точечные лимиты на логин/регистрацию/комментарии (см. api/router.ts,
// api/commentRouter.ts) считают отдельно и по более узким правилам — это
// именно общая страховка от банального скриптового флуда запросов, которую
// точечные лимиты не покрывают (например, массовый перебор GET-запросов
// к чтению данных). 300 запросов в минуту с одного IP — сайт активно ходит
// в API при обычной навигации (десятки запросов на страницу), поэтому лимит
// щедрый, чтобы не задеть живых людей за одним NAT/офисным IP.
app.use("/api/*", async (c, next) => {
  const ip = getClientIp(c.req.raw);
  const rl = checkRateLimit(`global:${ip}`, 300, 60 * 1000);
  if (!rl.allowed) {
    return c.json({ error: "Слишком много запросов, попробуйте чуть позже" }, 429);
  }
  await next();
});

// ─── Image upload endpoint ───
// Используется только в админке (изображения рецептов) — требует прав админа.
app.post("/api/upload-image", async (c) => {
  const isAdmin = await requireAdmin(c.req.header("Authorization"));
  if (!isAdmin) {
    return c.json({ error: "Требуются права администратора" }, 403);
  }
  try {
    const body = await c.req.parseBody();
    const file = body["file"];
    if (!file || typeof file === "string") {
      return c.json({ error: "No file uploaded" }, 400);
    }

    // Проверяем тип файла
    const allowedTypes = ["image/jpeg", "image/jpg", "image/png", "image/webp"];
    if (!allowedTypes.includes(file.type)) {
      return c.json({ error: "Only jpg, png, webp allowed" }, 400);
    }

    // Проверяем размер (макс 5MB)
    const maxSize = 5 * 1024 * 1024;
    if (file.size > maxSize) {
      return c.json({ error: "File too large (max 5MB)" }, 400);
    }

    // Генерируем уникальное имя
    const hash = crypto.randomBytes(8).toString("hex");

    // Уменьшаем фото до разумного размера (шапка рецепта показывается максимум ~1200px
    // шириной) — раньше фото с телефона 3-5 МБ сохранялось как есть.
    const arrayBuffer = await file.arrayBuffer();
    const resized = await resizeUploadIfNeeded(Buffer.from(arrayBuffer), file.type, 1600);
    const fileName = `recipe-${hash}${extForMime(resized.mimeType)}`;
    const filePath = path.join(uploadsDir, fileName);
    fs.writeFileSync(filePath, resized.buffer);

    // Возвращаем путь для heroImage
    const publicPath = `/uploads/recipes/${fileName}`;
    return c.json({ success: true, path: publicPath });
  } catch (err) {
    console.error("Upload error:", err);
    return c.json({ error: "Upload failed" }, 500);
  }
});

// ─── Place menu file upload endpoint (PDF или фото страниц меню) ───
// Защищено проверкой админа (см. requireAdmin выше) — в отличие от соседних
// /api/upload-place-image и т.п., у которых такой проверки исторически нет.
app.post("/api/upload-place-menu", async (c) => {
  const isAdmin = await requireAdmin(c.req.header("Authorization"));
  if (!isAdmin) {
    return c.json({ error: "Требуются права администратора" }, 403);
  }
  try {
    const body = await c.req.parseBody();
    const file = body["file"];
    if (!file || typeof file === "string") {
      return c.json({ error: "No file uploaded" }, 400);
    }

    const allowedTypes = ["application/pdf", "image/jpeg", "image/jpg", "image/png", "image/webp"];
    if (!allowedTypes.includes(file.type)) {
      return c.json({ error: "Разрешены только PDF, jpg, png, webp" }, 400);
    }

    const maxSize = 15 * 1024 * 1024; // 15MB — сканы меню PDF бывают крупнее обычных фото
    if (file.size > maxSize) {
      return c.json({ error: "Файл слишком большой (макс. 15MB)" }, 400);
    }

    const hash = crypto.randomBytes(8).toString("hex");

    // PDF — как есть (страницы меню, разрешение не по пикселям браузера); фото меню —
    // уменьшаем: это скан/фото странички, а не что-то, что печатают в оригинальном размере.
    // Расширение файла берём по РЕЗУЛЬТАТУ (для фото — после возможной PNG→JPEG конвертации).
    const arrayBuffer = await file.arrayBuffer();
    const isPdf = file.type === "application/pdf";
    const resized = isPdf ? null : await resizeUploadIfNeeded(Buffer.from(arrayBuffer), file.type, 1800);
    const outBuffer = isPdf ? Buffer.from(arrayBuffer) : resized!.buffer;
    const outExt = isPdf ? ".pdf" : extForMime(resized!.mimeType);
    const fileName = `menu-${hash}${outExt}`;
    const filePath = path.join(menusDir, fileName);
    fs.writeFileSync(filePath, outBuffer);

    const publicPath = `/uploads/menus/${fileName}`;
    return c.json({ success: true, path: publicPath, originalName: file.name });
  } catch (err) {
    console.error("Menu upload error:", err);
    return c.json({ error: "Upload failed" }, 500);
  }
});

// ─── Label example image upload endpoint (для витрины на странице генератора) ───
// Защищено проверкой админа — те же причины и тот же паттерн, что у upload-place-menu.
app.post("/api/upload-label-example", async (c) => {
  const isAdmin = await requireAdmin(c.req.header("Authorization"));
  if (!isAdmin) {
    return c.json({ error: "Требуются права администратора" }, 403);
  }
  try {
    const body = await c.req.parseBody();
    const file = body["file"];
    if (!file || typeof file === "string") {
      return c.json({ error: "No file uploaded" }, 400);
    }

    const allowedTypes = ["image/jpeg", "image/jpg", "image/png", "image/webp"];
    if (!allowedTypes.includes(file.type)) {
      return c.json({ error: "Разрешены только jpg, png, webp" }, 400);
    }

    const maxSize = 10 * 1024 * 1024; // 10MB
    if (file.size > maxSize) {
      return c.json({ error: "Файл слишком большой (макс. 10MB)" }, 400);
    }

    const hash = crypto.randomBytes(8).toString("hex");

    const arrayBuffer = await file.arrayBuffer();
    const resized = await resizeUploadIfNeeded(Buffer.from(arrayBuffer), file.type, 1600);
    const fileName = `example-${hash}${extForMime(resized.mimeType)}`;
    const filePath = path.join(labelExamplesDir, fileName);
    fs.writeFileSync(filePath, resized.buffer);

    const publicPath = `/uploads/label-examples/${fileName}`;
    return c.json({ success: true, path: publicPath });
  } catch (err) {
    console.error("Label example upload error:", err);
    return c.json({ error: "Upload failed" }, 500);
  }
});

// ─── Place image upload endpoint ───
// Используется только в парсере заведений в админке — требует прав админа.
app.post("/api/upload-place-image", async (c) => {
  const isAdmin = await requireAdmin(c.req.header("Authorization"));
  if (!isAdmin) {
    return c.json({ error: "Требуются права администратора" }, 403);
  }
  try {
    const body = await c.req.parseBody();
    const file = body["file"];
    if (!file || typeof file === "string") {
      return c.json({ error: "No file uploaded" }, 400);
    }

    const allowedTypes = ["image/jpeg", "image/jpg", "image/png", "image/webp"];
    if (!allowedTypes.includes(file.type)) {
      return c.json({ error: "Only jpg, png, webp allowed" }, 400);
    }

    const maxSize = 5 * 1024 * 1024;
    if (file.size > maxSize) {
      return c.json({ error: "File too large (max 5MB)" }, 400);
    }

    const hash = crypto.randomBytes(8).toString("hex");

    const arrayBuffer = await file.arrayBuffer();
    const resized = await resizeUploadIfNeeded(Buffer.from(arrayBuffer), file.type, 1600);
    const fileName = `place-${hash}${extForMime(resized.mimeType)}`;
    const filePath = path.join(placesDir, fileName);
    fs.writeFileSync(filePath, resized.buffer);

    const publicPath = `/uploads/places/${fileName}`;
    return c.json({ success: true, path: publicPath });
  } catch (err) {
    console.error("Place image upload error:", err);
    return c.json({ error: "Upload failed" }, 500);
  }
});

// ─── Label template upload endpoint ───
// ВАЖНО: раньше здесь была автоматическая склейка "_base.png" (линии
// ДАТА/КРЕПОСТЬ/%) поверх каждого загруженного шаблона через Python.
// Убрано: она вплавляла линии в файл НАВСЕГДА при каждой заливке, из-за
// чего при повторной загрузке одного и того же шаблона линии клеились
// друг на друга (видно на текущем id=1 — тройной наплыв "ДАТА/КРЕПОСТЬ").
// Теперь этот эндпоинт просто сохраняет файл как есть — рамка/узоры/линии
// уже должны быть частью самого шаблона (нарисованы в оригинале), а фото
// пользователя накладывается динамически при рендере через
// labelTemplateRouter.render (api/lib/labelEngine.ts), не портя исходник.
// Используется только в админке (шаблоны этикеток) — требует прав админа.
app.post("/api/upload-label", async (c) => {
  const isAdmin = await requireAdmin(c.req.header("Authorization"));
  if (!isAdmin) {
    return c.json({ error: "Требуются права администратора" }, 403);
  }
  try {
    const body = await c.req.parseBody();
    const file = body["file"];
    if (!file || typeof file === "string") {
      return c.json({ error: "No file uploaded" }, 400);
    }
    const allowedTypes = ["image/jpeg", "image/jpg", "image/png", "image/webp"];
    if (!allowedTypes.includes(file.type)) {
      return c.json({ error: "Only jpg, png, webp allowed" }, 400);
    }
    const maxSize = 10 * 1024 * 1024; // 10MB для этикеток
    if (file.size > maxSize) {
      return c.json({ error: "File too large (max 10MB)" }, 400);
    }
    const ext = file.type === "image/png" ? ".png" : file.type === "image/webp" ? ".webp" : ".jpg";
    const hash = crypto.randomBytes(8).toString("hex");
    const fileName = `label-${hash}${ext}`;
    const filePath = path.join(labelsDir, fileName);
    const arrayBuffer = await file.arrayBuffer();
    fs.writeFileSync(filePath, Buffer.from(arrayBuffer));

    const publicPath = `/uploads/labels/${fileName}`;
    return c.json({ success: true, path: publicPath });
  } catch (err) {
    console.error("Label upload error:", err);
    return c.json({ error: "Upload failed" }, 500);
  }
});

// ─── Tracker (infusion) image upload endpoint ───
// Используется в трекере созревания обычными пользователями — требует
// авторизации (любой залогиненный), но не прав админа: это фото своей же
// настойки, а не публикация в общей базе рецептов/заведений.
app.post("/api/upload-tracker-image", async (c) => {
  const userId = await getAuthedUserId(c.req.header("Authorization"));
  if (!userId) {
    return c.json({ error: "Требуется авторизация" }, 401);
  }
  try {
    const body = await c.req.parseBody();
    const file = body["file"];
    if (!file || typeof file === "string") {
      return c.json({ error: "No file uploaded" }, 400);
    }

    const allowedTypes = ["image/jpeg", "image/jpg", "image/png", "image/webp"];
    if (!allowedTypes.includes(file.type)) {
      return c.json({ error: "Only jpg, png, webp allowed" }, 400);
    }

    const maxSize = 5 * 1024 * 1024;
    if (file.size > maxSize) {
      return c.json({ error: "File too large (max 5MB)" }, 400);
    }

    const hash = crypto.randomBytes(8).toString("hex");

    const arrayBuffer = await file.arrayBuffer();
    const resized = await resizeUploadIfNeeded(Buffer.from(arrayBuffer), file.type, 1400);
    const fileName = `tracker-${hash}${extForMime(resized.mimeType)}`;
    const filePath = path.join(trackerDir, fileName);
    fs.writeFileSync(filePath, resized.buffer);

    const publicPath = `/uploads/trackers/${fileName}`;
    return c.json({ success: true, path: publicPath });
  } catch (err) {
    console.error("Tracker image upload error:", err);
    return c.json({ error: "Upload failed" }, 500);
  }
});

// ─── Avatar upload endpoint ───
// Свой аватар может загрузить только сам залогиненный пользователь.
app.post("/api/upload-avatar", async (c) => {
  const userId = await getAuthedUserId(c.req.header("Authorization"));
  if (!userId) {
    return c.json({ error: "Требуется авторизация" }, 401);
  }
  try {
    const body = await c.req.parseBody();
    const file = body["file"];
    if (!file || typeof file === "string") {
      return c.json({ error: "No file uploaded" }, 400);
    }

    const allowedTypes = ["image/jpeg", "image/jpg", "image/png", "image/webp"];
    if (!allowedTypes.includes(file.type)) {
      return c.json({ error: "Only jpg, png, webp allowed" }, 400);
    }

    const maxSize = 5 * 1024 * 1024;
    if (file.size > maxSize) {
      return c.json({ error: "File too large (max 5MB)" }, 400);
    }

    const hash = crypto.randomBytes(8).toString("hex");

    // Аватар показывается максимум ~80px — 400px с запасом на Retina более чем достаточно.
    const arrayBuffer = await file.arrayBuffer();
    const resized = await resizeUploadIfNeeded(Buffer.from(arrayBuffer), file.type, 400);
    const fileName = `avatar-${hash}${extForMime(resized.mimeType)}`;
    const filePath = path.join(avatarsDir, fileName);
    fs.writeFileSync(filePath, resized.buffer);

    const publicPath = `/uploads/avatars/${fileName}`;
    return c.json({ success: true, path: publicPath });
  } catch (err) {
    console.error("Avatar upload error:", err);
    return c.json({ error: "Upload failed" }, 500);
  }
});

// ─── Этикетка по своему фото + текстовое описание (GPT Image 2 /images/edits,
// проверено вручную curl'ом — работает через Timeweb Gateway). В отличие от
// генератора с нуля (labelGeneratorRouter.ts, tRPC, /images/generations),
// здесь на входе реальное фото пользователя — тарифицируется так же
// (10 ₽/генерация, без бесплатного лимита), но через обычный Hono-роут,
// т.к. нужна загрузка файла. ───
app.post("/api/edit-label-photo", async (c) => {
  const userId = await getAuthedUserId(c.req.header("authorization"));
  if (!userId) {
    return c.json({ error: "Требуется авторизация" }, 401);
  }

  let charge: Awaited<ReturnType<typeof chargeImageRequest>> | undefined;
  try {
    const body = await c.req.parseBody();
    const file = body["file"];
    const prompt = body["prompt"];
    const style = body["style"];
    const orientation = body["orientation"];
    const labelText = body["labelText"];
    const textPlacement = body["textPlacement"];
    if (!file || typeof file === "string") {
      return c.json({ error: "No file uploaded" }, 400);
    }
    if (typeof prompt !== "string" || !prompt.trim()) {
      return c.json({ error: "Опишите, что нужно сделать с фото" }, 400);
    }
    if (!file.type.startsWith("image/")) {
      return c.json({ error: "Ожидается изображение (JPG/PNG/WebP)" }, 400);
    }
    const maxSize = 10 * 1024 * 1024; // 10 МБ — с запасом для фото с телефона
    if (file.size > maxSize) {
      return c.json({ error: "Файл слишком большой (макс. 10 МБ)" }, 400);
    }

    // Списываем ДО обращения к ИИ — так же, как в labelGeneratorRouter.ts.
    charge = await chargeImageRequest(userId);

    const arrayBuffer = await file.arrayBuffer();
    let workingBuffer = Buffer.from(arrayBuffer);

    // Обрезаем под нужную ориентацию ДО сжатия — так итоговый файл меньше
    // и не тратим лишние токены на пиксели, которые всё равно обрежутся.
    if (orientation === "vertical" || orientation === "square" || orientation === "horizontal") {
      workingBuffer = await cropToOrientation(workingBuffer, orientation);
    }

    const { buffer: photoBuffer, filename: photoFilename, mimeType: photoMimeType } = await compressImageIfNeeded(
      workingBuffer,
      file.type
    );

    const finalPrompt = buildPhotoEditPrompt({
      description: prompt.trim(),
      style: typeof style === "string" ? style : undefined,
      labelText: typeof labelText === "string" ? labelText : undefined,
      textPlacement: textPlacement === "top" || textPlacement === "bottom" ? textPlacement : "middle",
    });

    const image = await editImage(finalPrompt, photoBuffer, photoFilename, photoMimeType);
    const imageData = await ensureImageBase64(image);

    await logAiUsage({ userId, requestType: "label_photo_edit", tokensUsed: 0, charge });

    // Сохраняем в ту же таблицу, что и обычную генерацию — те же "последние 3"
    // видны в ЛК, независимо от того, каким способом этикетка была создана.
    // Название в галерее — текст этикетки, если он был указан (понятнее для
    // поиска глазами), иначе само описание. Описание при этом всегда
    // сохраняем отдельно и полностью — раньше при отсутствии labelText
    // оно частично дублировало title (тоже обрезаясь до 500 символов),
    // а при наличии labelText вообще нигде не было видно в ЛК.
    const db = getDb();
    const labelTitle = typeof labelText === "string" && labelText.trim() ? labelText.trim() : prompt.trim();
    const [inserted] = await db.insert(generatedLabels).values({
      userId,
      title: labelTitle.slice(0, 500),
      description: prompt.trim(),
      imageBase64: imageData,
    });
    const labelId = Number(inserted.insertId);
    const existing = await db
      .select({ id: generatedLabels.id })
      .from(generatedLabels)
      .where(eq(generatedLabels.userId, userId))
      .orderBy(desc(generatedLabels.createdAt));
    for (const row of existing.slice(3)) {
      await db.delete(generatedLabels).where(eq(generatedLabels.id, row.id));
    }

    // labelId нужен, чтобы потом отправить эту этикетку на правки (labelGenerator.revise)
    return c.json({ success: true, image: { imageBase64: imageData }, labelId, revisionsLeft: LABEL_MAX_REVISIONS });
  } catch (err) {
    console.error("Label photo edit error:", err);
    if (charge) {
      await refundAiRequest(userId, charge);
      await logAiFailure({ userId, requestType: "label_photo_edit" });
    }
    const message = err instanceof Error ? err.message : "Не удалось обработать фото";
    return c.json({ error: message }, 500);
  }
});

// ─── Telegram webhook: сообщения пользователей боту напоминаний ───
// Регистрируется автоматически при старте сервера (см. serve() ниже).
// Подлинность запроса проверяем секретным заголовком, который Telegram
// присылает с каждым обновлением. Всегда отвечаем 200 после проверки —
// иначе Telegram будет бесконечно повторять доставку при нашей ошибке.
app.post("/api/webhooks/telegram", async (c) => {
  if (!isTelegramConfigured()) return c.json({ error: "not configured" }, 404);
  const got = Buffer.from(c.req.header("x-telegram-bot-api-secret-token") ?? "");
  const want = Buffer.from(telegramWebhookSecret());
  if (got.length !== want.length || !timingSafeEqual(got, want)) {
    return c.json({ error: "forbidden" }, 403);
  }
  const update = await c.req.json().catch(() => null);
  await handleTelegramUpdate(update);
  return c.json({ ok: true });
});

// ─── ЮKassa webhook: подтверждение оплаты (пополнение баланса ИЛИ донат) ───
// Настраивается в личном кабинете ЮKassa на событие payment.succeeded.
// Телу вебхука не доверяем напрямую (его в теории можно подделать) —
// перепроверяем статус платежа отдельным запросом к самой ЮKassa по id.
// Обработка идемпотентна (см. api/lib/balance.ts) — повторный вебхук
// по уже обработанному платежу просто ничего не сделает повторно.
app.post("/api/webhooks/yookassa", async (c) => {
  try {
    const body = (await c.req.json().catch(() => null)) as { object?: { id?: string } } | null;
    const paymentId = body?.object?.id;
    if (!paymentId) {
      return c.json({ error: "no payment id in webhook body" }, 400);
    }

    const payment = await fetchPaymentStatus(paymentId);
    if (payment.status !== "succeeded" || !payment.paid) {
      // Платёж отменён/ещё не завершён — не ошибка, просто нечего зачислять.
      return c.json({ ok: true, skipped: true });
    }

    const amountKopecks = Math.round(parseFloat(payment.amount.value) * 100);
    const kind = payment.metadata?.kind;

    if (kind === "donation") {
      // Донат — можно и без userId (анонимная поддержка проекта).
      const userId = payment.metadata?.userId ? Number(payment.metadata.userId) : undefined;
      const result = await recordDonation({
        userId: userId && !Number.isNaN(userId) ? userId : undefined,
        amountKopecks,
        externalId: payment.id,
        name: payment.metadata?.name,
        message: payment.metadata?.message,
      });
      return c.json({ ok: true, recorded: result.recorded });
    }

    // По умолчанию — пополнение баланса, для него userId обязателен.
    const userId = Number(payment.metadata?.userId);
    if (!userId || Number.isNaN(userId)) {
      console.error("YooKassa webhook: no userId in payment metadata", payment.id);
      return c.json({ error: "no userId in payment metadata" }, 400);
    }

    const result = await creditTopup({
      userId,
      amountKopecks,
      externalId: payment.id,
      meta: { source: "yookassa_webhook" },
    });

    return c.json({ ok: true, credited: result.credited });
  } catch (err) {
    console.error("YooKassa webhook error:", err);
    return c.json({ error: "internal error" }, 500);
  }
});

// ─── robots.txt и sitemap.xml — для индексации поисковиками ───
// ─── Отписка от рассылок ───
// GET только показывает страницу с кнопкой (почтовые сканеры открывают ссылки
// из писем сами — отписывать по GET нельзя). POST выполняет отписку; на него же
// идёт «one-click» из заголовка List-Unsubscribe у Gmail/Mail.ru.
function unsubscribePage(title: string, text: string, form?: { action: string; button: string }): string {
  return `<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title></head>
<body style="margin:0;background:#faf6f0;font-family:Arial,Helvetica,sans-serif;color:#2c1810;">
<div style="max-width:460px;margin:12vh auto;padding:32px 28px;background:#fff;border:1px solid #e8ddd0;border-radius:16px;text-align:center;">
<h1 style="font-family:Georgia,serif;font-size:24px;margin:0 0 12px;">${title}</h1>
<p style="color:#6b4c3a;line-height:1.6;margin:0 0 22px;">${text}</p>
${form ? `<form method="post" action="${form.action}"><button type="submit" style="background:#b87333;color:#fff;border:0;border-radius:10px;padding:12px 24px;font-size:15px;font-weight:bold;cursor:pointer;">${form.button}</button></form>` : ""}
<p style="margin:22px 0 0;"><a href="/" style="color:#8b5a2b;">На сайт «Ай, настойка!»</a></p></div></body></html>`;
}

function parseUnsubscribe(c: { req: { query: (k: string) => string | undefined } }): { userId: number; token: string; resub: boolean } | null {
  const userId = Number(c.req.query("u"));
  const token = c.req.query("t") ?? "";
  if (!Number.isInteger(userId) || userId <= 0 || !token || !verifyUnsubscribeToken(userId, token)) return null;
  return { userId, token, resub: c.req.query("a") === "resub" };
}

app.get("/unsubscribe", (c) => {
  const p = parseUnsubscribe(c);
  if (!p) return c.html(unsubscribePage("Ссылка не подошла", "Ссылка устарела или повреждена. Если вы хотите отписаться, напишите нам: ai-nastoika@mail.ru."), 400);
  const action = `/unsubscribe?u=${p.userId}&t=${p.token}${p.resub ? "&a=resub" : ""}`;
  return c.html(
    p.resub
      ? unsubscribePage("Вернуть письма?", "Мы будем изредка присылать поздравления и новости сайта.", { action, button: "Да, присылайте" })
      : unsubscribePage("Отписаться от писем?", "Праздничные поздравления и новости сайта перестанут приходить на вашу почту. Служебные письма (подтверждение почты, сброс пароля) это не затронет.", { action, button: "Отписаться" })
  );
});

app.post("/unsubscribe", async (c) => {
  const p = parseUnsubscribe(c);
  if (!p) return c.html(unsubscribePage("Ссылка не подошла", "Ссылка устарела или повреждена."), 400);
  await setOptout(p.userId, !p.resub);
  return c.html(
    p.resub
      ? unsubscribePage("Готово", "Письма снова включены. Спасибо, что вы с нами!")
      : unsubscribePage("Вы отписаны", `Больше не будем присылать рассылки. Передумали? <a href="/unsubscribe?u=${p.userId}&t=${p.token}&a=resub" style="color:#8b5a2b;">Вернуть письма</a>.`)
  );
});

app.get("/robots.txt", (c) => {
  return c.text(
    [
      "User-agent: *",
      "Allow: /",
      // Служебные разделы — не для поиска.
      "Disallow: /admin",
      "Disallow: /profile",
      "Disallow: /login",
      "Disallow: /reset-password",
      "Disallow: /tools/parse-",
      "Disallow: /api/",
      // Яндекс: ?start=1 (кнопка «Поставить настойку») — тот же рецепт, не дубль.
      "Clean-param: start /recipe/",
      "",
      "Sitemap: https://ai-nastoika.ru/sitemap.xml",
    ].join("\n"),
    200,
    { "Content-Type": "text/plain; charset=utf-8" }
  );
});

app.get("/sitemap.xml", async (c) => {
  let allRecipes: { slug: string; createdAt: Date }[] = [];
  let allPlaces: { slug: string; createdAt: Date }[] = [];
  try {
    const db = getDb();
    allRecipes = await db.select({ slug: recipes.slug, createdAt: recipes.createdAt }).from(recipes);
    // На барной карте показываем только одобренные места — та же логика в sitemap,
    // иначе поисковик будет заходить на страницы заведений, которых ещё нет на сайте.
    allPlaces = await db
      .select({ slug: places.slug, createdAt: places.createdAt })
      .from(places)
      .where(eq(places.status, "approved"));
  } catch (err) {
    // БД на секунду недоступна — лучше отдать sitemap хотя бы со статичными
    // страницами, чем упасть 500-й на весь sitemap.xml.
    console.error("[sitemap] не удалось получить рецепты/места из БД:", err);
  }

  const staticUrls = [
    { loc: "https://ai-nastoika.ru/", priority: "1.0" },
    { loc: "https://ai-nastoika.ru/recipes", priority: "0.9" },
    { loc: "https://ai-nastoika.ru/barmap", priority: "0.9" },
    { loc: "https://ai-nastoika.ru/tools", priority: "0.7" },
    { loc: "https://ai-nastoika.ru/label", priority: "0.6" },
    { loc: "https://ai-nastoika.ru/label/generate", priority: "0.5" },
    ...OCCASIONS.map((o) => ({ loc: `https://ai-nastoika.ru/label/povod/${o.slug}`, priority: "0.6" })),
    { loc: "https://ai-nastoika.ru/rules", priority: "0.3" },
  ];

  const urls = [
    ...staticUrls.map((u) => `  <url><loc>${u.loc}</loc><priority>${u.priority}</priority></url>`),
    ...allRecipes.map(
      (r) =>
        `  <url><loc>https://ai-nastoika.ru/recipe/${r.slug}</loc><lastmod>${new Date(r.createdAt).toISOString().split("T")[0]}</lastmod><priority>0.8</priority></url>`
    ),
    ...allPlaces.map(
      (p) =>
        `  <url><loc>https://ai-nastoika.ru/place/${p.slug}</loc><lastmod>${new Date(p.createdAt).toISOString().split("T")[0]}</lastmod><priority>0.6</priority></url>`
    ),
  ].join("\n");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>`;
  return c.text(xml, 200, { "Content-Type": "application/xml; charset=utf-8" });
});

// ─── Serve uploaded files ───
app.get("/uploads/*", async (c) => {
  const relativePath = c.req.path.replace("/uploads/", "");
  const filePath = path.resolve(__dirname, "..", "uploads", relativePath);
  try {
    const content = fs.readFileSync(filePath);
    const ext = path.extname(filePath);
    const ct: Record<string, string> = {
      ".png": "image/png",
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".webp": "image/webp",
    };
    return new Response(content, {
      headers: {
        "Content-Type": ct[ext] || "application/octet-stream",
        "Cache-Control": "public, max-age=31536000",
      },
    });
  } catch {
    return c.notFound();
  }
});

// tRPC handler
app.use("/api/trpc/*", async (c) => {
  return fetchRequestHandler({
    endpoint: "/api/trpc",
    req: c.req.raw,
    router: appRouter,
    createContext,
  });
});

// Static files
app.get("/assets/*", async (c) => {
  const filePath = path.join(distPath, c.req.path);
  try {
    const content = fs.readFileSync(filePath);
    const ext = path.extname(filePath);
    const ct: Record<string, string> = {
      ".js": "application/javascript",
      ".css": "text/css",
      ".png": "image/png",
      ".jpg": "image/jpeg",
      ".svg": "image/svg+xml",
      ".woff2": "font/woff2",
    };
    // Файлы в /assets собирает Vite с хешем содержимого в имени (index-DQisF09Q.js):
    // после каждого деплоя имя новое, значит старую версию хранить в браузере можно
    // сколько угодно — устаревшей она не станет. Раньше заголовка не было вовсе, и
    // браузер заново качал весь бандл при каждом заходе на сайт.
    return new Response(content, {
      headers: {
        "Content-Type": ct[ext] || "application/octet-stream",
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  } catch {
    return c.notFound();
  }
});

// Static images in root dist folder
app.get("*", async (c) => {
  const ext = path.extname(c.req.path);
  const imageExts = [".jpg", ".jpeg", ".png", ".svg", ".ico", ".webp", ".gif", ".woff2", ".woff", ".ttf"];
  // manifest.json и sw.js раньше сюда не попадали и падали в SPA-заглушку ниже —
  // браузер получал HTML вместо JSON/JS. sw.js особенно важен: без него Chrome
  // на Android не предлагает "Установить как приложение" (см. комментарий в
  // самом public/sw.js) — ломалось молча, без явной ошибки в консоли.
  // .html — для файлов подтверждения владения сайтом (Яндекс.Вебмастер,
  // Google Search Console дают файл вида yandex_XXXX.html, который должен
  // отдаваться как есть по прямому адресу, а не попадать в SPA-заглушку).
  const staticExts: Record<string, string> = { ".json": "application/json", ".js": "application/javascript", ".txt": "text/plain", ".html": "text/html" };
  if (imageExts.includes(ext) || ext in staticExts) {
    const filePath = path.join(distPath, c.req.path);
    try {
      const content = fs.readFileSync(filePath);
      const ct: Record<string, string> = {
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".svg": "image/svg+xml",
        ".ico": "image/x-icon",
        ".webp": "image/webp",
        ".gif": "image/gif",
        ".woff2": "font/woff2",
        ".woff": "font/woff",
        ".ttf": "font/ttf",
        ...staticExts,
      };
      // Картинки и шрифты в корне (логотип, фото главной) — без хеша в имени: если
      // файл заменят, у посетителей он обновится в течение суток. sw.js, manifest.json,
      // файлы подтверждения сайта (.html/.txt) — без хранения: браузер всегда
      // сверяется с сервером, иначе обновления service worker и манифеста застревают.
      const cacheControl = ext in staticExts ? "no-cache" : "public, max-age=86400";
      return new Response(content, {
        headers: { "Content-Type": ct[ext] || "application/octet-stream", "Cache-Control": cacheControl },
      });
    } catch {
      return c.notFound();
    }
  }
  // SPA fallback — по умолчанию отдаём общий index.html как есть, но для
  // known-страниц (рецепт, заведение) подставляем реальные title/description/og
  // прямо в HTML на сервере. Иначе поисковик (особенно Яндекс, который заметно
  // хуже Google выполняет JS при обходе) видит одинаковый заголовок и описание
  // на всех страницах сайта — это плохо и для позиций, и для вида в выдаче.
  // Серверный счётчик посещений (устойчив к блокировщикам, в отличие от
  // Метрики/Google). Fire-and-forget: не ждём результат и глушим ошибки, чтобы
  // счётчик ни при каких условиях не задерживал и не ломал отдачу страницы.
  // Сюда попадают только HTML-страницы — API и статика отсеяны маршрутами выше.
  // Реальный IP за Nginx-прокси Timeweb приходит в x-forwarded-for.
  // Сама страница (index.html) хранится в браузере без срока годности: после деплоя
  // в ней новые имена JS/CSS, и посетитель должен получить её сразу, а не через день.
  // Заголовок, выставленный через c.header, попадает во все c.html(...) ниже.
  c.header("Cache-Control", "no-cache");

  {
    const xff = c.req.header("x-forwarded-for");
    const ip = xff ? xff.split(",")[0].trim() : (c.req.header("x-real-ip") || null);
    const ua = c.req.header("user-agent") || null;
    // Считаем только похожее на человека: браузер всегда шлёт Accept-Language,
    // а сканеры уязвимостей и скрипты — как правило, нет; и только реальные
    // страницы сайта (бот, дёргающий /wp-login.php, посетителем не является).
    const pth = c.req.path.replace(/\/+$/, "") || "/";
    const realPage = KNOWN_PATHS.has(pth) || /^\/(recipe|place|label\/povod)\/[^/]+$/.test(pth);
    if (realPage && c.req.header("accept-language")) void recordVisit(ip, ua);
  }

  let file: string;
  try {
    file = fs.readFileSync(path.join(distPath, "index.html"), "utf-8");
  } catch {
    return c.text("index.html not found", 500);
  }

  // Обогащение мета-тегов — необязательное: если БД на секунду недоступна или
  // рецепт/место не найдены, всё равно отдаём страницу как есть (React сам
  // разберётся на клиенте), а не 500-ю ошибку. Раньше здесь был один общий
  // try/catch на весь блок, и сбой похода в БД полностью ронял страницу —
  // нашли на смоук-тесте перед деплоем.
  let notFound = false;
  try {
    const recipeMatch = c.req.path.match(/^\/recipe\/([^/]+)\/?$/);
    const placeMatch = c.req.path.match(/^\/place\/([^/]+)\/?$/);
    const occasionMatch = c.req.path.match(/^\/label\/povod\/([^/]+)\/?$/);

    // Повод для этикетки: /label/povod/<slug> — содержимое в api/lib/labelOccasions.ts
    if (occasionMatch) {
      const occasion = findOccasion(decodeURIComponent(occasionMatch[1]));
      if (occasion) {
        const faq = [occasion.faqExtra, ...COMMON_FAQ];
        const jsonLd = {
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
        };
        const meta = injectMeta(
          file,
          {
            title: occasion.seoTitle,
            description: occasion.seoDescription,
            url: `https://ai-nastoika.ru/label/povod/${occasion.slug}`,
            image: "https://ai-nastoika.ru/og-image.jpg",
          },
          jsonLd
        );
        return c.html(injectBody(meta, renderOccasionHtml({ ...occasion, faq })));
      }
      notFound = true; // такого повода нет
    }

    if (recipeMatch) {
      const db = getDb();
      const [recipe] = await db.select().from(recipes).where(eq(recipes.slug, recipeMatch[1]));
      if (recipe) {
        const title = `${recipe.title} — рецепт домашней настойки | Ай, настойка!`;
        const description = (recipe.subtitle || `Рецепт настойки «${recipe.title}» с пошаговой инструкцией и советами.`).slice(0, 300);
        const url = `https://ai-nastoika.ru/recipe/${recipe.slug}`;
        const image = absoluteUrl(recipe.heroImage || "/og-image.jpg");

        const ingredients = await db
          .select({ name: recipeIngredients.name, amount: recipeIngredients.amount, note: recipeIngredients.note })
          .from(recipeIngredients)
          .where(eq(recipeIngredients.recipeId, recipe.id))
          .orderBy(recipeIngredients.sortOrder, recipeIngredients.id);
        const steps = await db
          .select({ stepNum: recipeSteps.stepNum, title: recipeSteps.title, text: recipeSteps.text })
          .from(recipeSteps)
          .where(eq(recipeSteps.recipeId, recipe.id))
          .orderBy(recipeSteps.stepNum);

        const cookTime = parseDurationToISO8601(recipe.time);
        const jsonLd = {
          "@context": "https://schema.org",
          "@type": "Recipe",
          name: recipe.title,
          description,
          image,
          recipeCategory: recipe.categoryLabel || recipe.category,
          // Все рецепты сайта — русская традиция домашнего настаивания, это
          // верно для 100% каталога, а не догадка под конкретный рецепт.
          recipeCuisine: "Русская",
          // Настоящих индивидуальных фото на каждый шаг нет — используем
          // фото готового напитка как честный fallback, это то, что
          // рекомендует сама Google, если отдельных иллюстраций к шагам нет.
          // name/url — из реального заголовка шага (recipe_steps.title, тот
          // же текст, что виден на странице) и настоящего якоря на странице
          // (id="step-N" в RecipeDetail.tsx) — не выдумываем то, чего нет.
          recipeInstructions: steps.map((s) => ({
            "@type": "HowToStep",
            name: s.title || `Шаг ${s.stepNum}`,
            text: s.text,
            image,
            url: `${url}#step-${s.stepNum}`,
          })),
          recipeIngredient: ingredients.map((i) => `${i.name}${i.amount ? ` — ${i.amount}` : ""}`),
          author: {
            "@type": "Person",
            name: recipe.authorName || "Ай, настойка!",
          },
          keywords: [recipe.categoryLabel || recipe.category, "домашняя настойка", "рецепт настойки", recipe.title]
            .filter(Boolean)
            .join(", "),
          ...(cookTime ? { cookTime } : {}),
          ...(recipe.rating && Number(recipe.rating) > 0
            ? { aggregateRating: { "@type": "AggregateRating", ratingValue: recipe.rating, reviewCount: recipe.reviews || 1 } }
            : {}),
        };

        const body = renderRecipeHtml({
          title: recipe.title,
          subtitle: recipe.subtitle,
          category: recipe.categoryLabel || recipe.category,
          abv: recipe.abv,
          time: recipe.time,
          difficulty: recipe.difficulty,
          origin: recipe.origin,
          year: recipe.year,
          historyTitle: recipe.historyTitle,
          historyText: recipe.historyText,
          tastingColor: recipe.tastingColor,
          tastingDescription: recipe.tastingDescription,
          tastingPairing: recipe.tastingPairing,
          tastingTemp: recipe.tastingTemp,
          tastingGlass: recipe.tastingGlass,
          tips: recipe.tips,
          authorName: recipe.authorName,
          ingredients,
          steps,
        });
        return c.html(injectBody(injectMeta(file, { title, description, url, image }, jsonLd), body));
      }
      notFound = true; // такого рецепта нет в базе
    }

    if (placeMatch) {
      const db = getDb();
      const [place] = await db.select().from(places).where(eq(places.slug, placeMatch[1]));
      if (place) {
        const title = `${place.name} — бар с настойками${place.city ? `, ${place.city}` : ""} | Ай, настойка!`;
        const description = (place.description || `${place.name} — заведение с настойками и наливками в барной карте «Ай, настойка!».`).slice(0, 300);
        const url = `https://ai-nastoika.ru/place/${place.slug}`;
        const image = absoluteUrl(place.image || "/og-image.jpg");
        const meta = injectMeta(file, { title, description, url, image });
        // Текст страницы отдаём роботу только для одобренных заведений.
        return c.html(place.status === "approved" ? injectBody(meta, renderPlaceHtml(place)) : meta);
      }
      notFound = true; // такого заведения нет в базе
    }

    // Статичные разделы сайта — свои title/description для поисковиков и
    // превью в мессенджерах. Ключ — путь без завершающего слэша.
    const staticPath = c.req.path.replace(/\/+$/, "") || "/";
    if (!recipeMatch && !placeMatch && !occasionMatch && !KNOWN_PATHS.has(staticPath)) notFound = true;
    const staticMeta = STATIC_PAGE_META[staticPath];
    if (staticMeta) {
      let page = injectMeta(file, {
        title: staticMeta.title,
        description: staticMeta.description,
        url: `https://ai-nastoika.ru${staticPath === "/" ? "/" : staticPath}`,
        image: "https://ai-nastoika.ru/og-image.jpg",
      });
      // Текст для робота (список рецептов/заведений). Сбой базы здесь не должен
      // лишать страницу уже подготовленных мета-тегов.
      try {
        page = await injectListingBody(page, staticPath);
      } catch (err) {
        console.error("[seo-body] не удалось собрать текст страницы:", staticPath, err);
      }
      // Праздничный раздел на главной: флаг кладём в страницу заранее, чтобы
      // он появлялся сразу, а не «выталкивал» контент вниз после загрузки.
      if (staticPath === "/") {
        try {
          if (await isHolidayHeroOn()) page = page.replace("</head>", "<script>window.__HOLIDAY__=1</script></head>");
        } catch (err) {
          console.error("[holiday] не удалось прочитать настройку:", err);
        }
      }
      return c.html(page);
    }
  } catch (err) {
    console.error("[meta-injection] не удалось обогатить мета-теги, отдаю страницу как есть:", err);
    notFound = false; // сбой базы — не объявляем страницу несуществующей
  }

  // Несуществующий адрес: то же приложение (покажет страницу «не найдено»),
  // но с кодом 404, чтобы поисковик не индексировал мусорные адреса.
  if (notFound) {
    return c.html(
      file.replace("</head>", '<meta name="robots" content="noindex" /></head>'),
      404
    );
  }

  return c.html(file);
});

const port = Number(process.env.PORT || 3000);
serve({ fetch: app.fetch, port }, () => {
  console.log(`Server: http://localhost:${port}`);
  seedAdmin();
  startWebsiteCheckCron();
  startTrackerReminderCron();
  if (isTelegramConfigured()) {
    if (telegramUsesPolling()) startTelegramPolling();
    else if (process.env.SITE_URL) void registerTelegramWebhook(process.env.SITE_URL);
    else console.warn("[telegram] SITE_URL не задан — вебхук бота не зарегистрирован");
  }
});

export default app;
