/**
 * Простой HTML с содержимым страницы для поисковых роботов.
 *
 * Сайт — одностраничное приложение: в index.html лежит пустой <div id="root">,
 * и весь текст появляется только после выполнения JS. Google его выполняет,
 * Яндекс — хуже и позже. Поэтому сервер подставляет сюда те же данные, что
 * человек увидит в интерфейсе. Как только загрузится React (createRoot),
 * он целиком заменяет эту вставку живым приложением.
 *
 * Правила: только данные, видимые пользователю (никакой «невидимки для
 * роботов»); любое значение из базы экранируется.
 */

export function esc(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const NAV = `<nav aria-label="Разделы сайта"><a href="/">Главная</a> · <a href="/recipes">Рецепты</a> · <a href="/tools">Инструменты</a> · <a href="/label">Этикетки</a> · <a href="/barmap">Карта баров</a> · <a href="/vinokur">Винокуру</a> · <a href="/about">О проекте</a></nav>`;

// Минимальные стили под цвет сайта: пока грузится JS, вставка не должна
// выглядеть «сломанной».
const WRAP_STYLE =
  "max-width:760px;margin:0 auto;padding:24px 20px;font-family:Georgia,'Times New Roman',serif;line-height:1.65;color:#2b2118";

function wrap(inner: string): string {
  return `<main id="seo-content" style="${WRAP_STYLE}">${NAV}${inner}</main>`;
}

/** Подставляет содержимое в пустой корень приложения. */
export function injectBody(html: string, content: string): string {
  return html.replace('<div id="root"></div>', `<div id="root">${content}</div>`);
}

/** Поле-список из базы: в MySQL приходит массивом, в MariaDB (JSON = текст) — строкой. */
function asStrings(v: unknown): string[] {
  let arr: unknown = v;
  if (typeof v === "string") {
    try { arr = JSON.parse(v); } catch { return []; }
  }
  return Array.isArray(arr) ? arr.map((x) => String(x)).filter(Boolean) : [];
}

function para(text: string | null | undefined): string {
  const t = (text ?? "").trim();
  if (!t) return "";
  return t
    .split(/\n{2,}/)
    .map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`)
    .join("");
}

function listItems(items: string[]): string {
  return items.length ? `<ul>${items.map((i) => `<li>${i}</li>`).join("")}</ul>` : "";
}

export type RecipeBody = {
  title: string;
  subtitle: string | null;
  category: string | null;
  abv: string | null;
  time: string | null;
  difficulty: string | null;
  origin: string | null;
  year: string | null;
  historyTitle: string | null;
  historyText: string | null;
  tastingColor: string | null;
  tastingDescription: string | null;
  tastingPairing: unknown;
  tastingTemp: string | null;
  tastingGlass: string | null;
  tips: unknown;
  authorName: string | null;
  ingredients: { name: string; amount: string | null; note: string | null }[];
  steps: { stepNum: number; title: string | null; text: string }[];
};

export function renderRecipeHtml(r: RecipeBody): string {
  const facts = [
    r.category && `Категория: ${esc(r.category)}`,
    r.abv && `Крепость: ${esc(r.abv)}`,
    r.time && `Время приготовления: ${esc(r.time)}`,
    r.difficulty && `Сложность: ${esc(r.difficulty)}`,
    r.origin && `Происхождение: ${esc(r.origin)}`,
  ].filter(Boolean) as string[];

  const ingredients = r.ingredients.map(
    (i) => `${esc(i.name)}${i.amount ? ` — ${esc(i.amount)}` : ""}${i.note ? ` (${esc(i.note)})` : ""}`
  );
  const steps = r.steps.length
    ? `<ol>${r.steps
        .map((s) => `<li id="step-${s.stepNum}">${s.title ? `<strong>${esc(s.title)}.</strong> ` : ""}${esc(s.text)}</li>`)
        .join("")}</ol>`
    : "";

  const pairing = asStrings(r.tastingPairing);
  const tips = asStrings(r.tips);
  const tasting = [
    r.tastingColor && `<p><strong>Цвет и аромат.</strong> ${esc(r.tastingColor)}</p>`,
    r.tastingDescription && para(r.tastingDescription),
    r.tastingTemp && `<p>Температура подачи: ${esc(r.tastingTemp)}</p>`,
    r.tastingGlass && `<p>Посуда: ${esc(r.tastingGlass)}</p>`,
    pairing.length ? `<p>Хорошо сочетается: ${pairing.map(esc).join(", ")}</p>` : "",
  ]
    .filter(Boolean)
    .join("");

  return wrap(
    `<article>` +
      `<h1>${esc(r.title)}</h1>` +
      (r.subtitle ? `<p><em>${esc(r.subtitle)}</em></p>` : "") +
      listItems(facts) +
      (ingredients.length ? `<h2>Ингредиенты</h2>${listItems(ingredients)}` : "") +
      (steps ? `<h2>Приготовление</h2>${steps}` : "") +
      (tips.length ? `<h2>Советы мастера</h2>${listItems(tips.map(esc))}` : "") +
      (tasting ? `<h2>Дегустация</h2>${tasting}` : "") +
      (r.historyTitle && r.historyText
        ? `<h2>${esc(r.historyTitle)}</h2>${r.year ? `<p>${esc(r.year)}</p>` : ""}${para(r.historyText)}`
        : "") +
      (r.authorName ? `<p>Предложено пользователем ${esc(r.authorName)}</p>` : "") +
      `<p><a href="/recipes">Все рецепты</a></p>` +
      `</article>`
  );
}

export type RecipeListItem = { slug: string; title: string; subtitle: string | null; category: string | null };

function recipeLinks(list: RecipeListItem[]): string {
  return listItems(
    list.map(
      (r) =>
        `<a href="/recipe/${encodeURIComponent(r.slug)}">${esc(r.title)}</a>` +
        (r.subtitle ? ` — ${esc(r.subtitle)}` : "")
    )
  );
}

export function renderRecipesCatalogHtml(list: RecipeListItem[]): string {
  return wrap(
    `<h1>Рецепты домашних настоек и наливок</h1>` +
      `<p>Каталог проверенных рецептов: ягодные, травяные, пряные и ореховые настойки. У каждого рецепта — ингредиенты, сроки настаивания и пошаговая инструкция.</p>` +
      recipeLinks(list)
  );
}

export function renderHomeHtml(list: RecipeListItem[]): string {
  return wrap(
    `<h1>Ай, настойка! — домашние настойки: рецепты, этикетки и карта баров</h1>` +
      `<p>Рецепты домашних настоек и наливок, калькуляторы крепости и вкуса, конструктор этикеток на бутылку и карта баров, где подают настойки.</p>` +
      `<h2>Рецепты</h2>` +
      recipeLinks(list) +
      `<p><a href="/recipes">Все рецепты</a></p>`
  );
}

export type PlaceBody = {
  name: string;
  city: string | null;
  address: string | null;
  metro: string | null;
  phone: string | null;
  website: string | null;
  hours: string | null;
  price: string | null;
  description: string | null;
  infusionsHighlight: string | null;
  infusionsSignature: string | null;
  tags: unknown;
};

export function renderPlaceHtml(p: PlaceBody): string {
  const facts = [
    p.city && `Город: ${esc(p.city)}`,
    p.address && `Адрес: ${esc(p.address)}`,
    p.metro && `Метро: ${esc(p.metro)}`,
    p.hours && `Часы работы: ${esc(p.hours)}`,
    p.phone && `Телефон: ${esc(p.phone)}`,
    p.price && `Средний чек: ${esc(p.price)}`,
  ].filter(Boolean) as string[];
  const tags = asStrings(p.tags);
  return wrap(
    `<article>` +
      `<h1>${esc(p.name)}${p.city ? ` — бар с настойками, ${esc(p.city)}` : " — бар с настойками"}</h1>` +
      para(p.description) +
      listItems(facts) +
      (p.infusionsHighlight ? `<p><strong>Настойки.</strong> ${esc(p.infusionsHighlight)}</p>` : "") +
      (p.infusionsSignature ? `<p><strong>Фирменная.</strong> ${esc(p.infusionsSignature)}</p>` : "") +
      (tags.length ? `<p>${tags.map(esc).join(", ")}</p>` : "") +
      `<p><a href="/barmap">Все заведения на карте</a></p>` +
      `</article>`
  );
}

export function renderOccasionHtml(o: {
  heading: string;
  intro: string[];
  ideas: { title: string; brief: string }[];
  textTips: string[];
  styleTips: string[];
  faq: { q: string; a: string }[];
}): string {
  return wrap(
    `<article>` +
      `<h1>${esc(o.heading)}</h1>` +
      o.intro.map((p) => `<p>${esc(p)}</p>`).join("") +
      `<h2>Готовые сюжеты</h2>` +
      listItems(o.ideas.map((i) => `<strong>${esc(i.title)}.</strong> ${esc(i.brief)}`)) +
      `<h2>Что написать на этикетке</h2>` +
      listItems(o.textTips.map(esc)) +
      `<h2>Как выбрать стиль</h2>` +
      listItems(o.styleTips.map(esc)) +
      `<h2>Частые вопросы</h2>` +
      o.faq.map((f) => `<h3>${esc(f.q)}</h3><p>${esc(f.a)}</p>`).join("") +
      `<p><a href="/label">Все этикетки</a> · <a href="/label/generate">Создать этикетку</a></p>` +
      `</article>`
  );
}

export type PlaceListItem = { slug: string; name: string; city: string | null; address: string | null };

export function renderBarmapHtml(list: PlaceListItem[]): string {
  return wrap(
    `<h1>Карта баров с настойками</h1>` +
      `<p>Бары и заведения, где подают настойки и наливки: адреса, описания и меню.</p>` +
      listItems(
        list.map(
          (p) =>
            `<a href="/place/${encodeURIComponent(p.slug)}">${esc(p.name)}</a>` +
            (p.city || p.address ? ` — ${[p.city, p.address].filter(Boolean).map(esc).join(", ")}` : "")
        )
      )
  );
}
