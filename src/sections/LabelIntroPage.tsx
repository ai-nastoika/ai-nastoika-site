import { useState } from "react";
import { Link } from "react-router";
import PageHero from "@/components/PageHero";
import LabelExampleLightbox, { type LabelLightboxItem } from "@/components/LabelExampleLightbox";
import { trpc } from "@/providers/trpc";
import { Tag, Sparkles, Wand2, ImagePlus, Type, ArrowRight, Pencil, Download } from "lucide-react";

/* ─────────────────────────────────────────────────────────────────────────
   Вводная страница раздела «Этикетка» — статический редакторский лонгрид
   (по тому же принципу, что VinokurPage.tsx / RulesPage.tsx) плюс витрина
   примеров, которую пополняют администраторы через labelExampleRouter.
   Сам генератор — на отдельном шаге /label/generate, эта страница только
   объясняет и вдохновляет, не грузит форму генерации сразу.

   Порядок блоков (сверху вниз): герой → CTA → поводы (ведут на /label/povod/<slug>) →
   «3 шага» → витрина примеров (поднята выше, чтобы результат виден сразу) →
   «Что умеет ИИ» → финальный CTA.
   ───────────────────────────────────────────────────────────────────────── */

const steps: { icon: typeof Wand2; title: string; text: string }[] = [
  {
    icon: Pencil,
    title: "Опишите задумку",
    text: "Пара слов о поводе и стиле: «на юбилей папе, солидная тёмная с золотом» или «вишнёвая, акварель, ягоды и веточки». Чем конкретнее — тем точнее результат.",
  },
  {
    icon: ImagePlus,
    title: "Добавьте фото и текст",
    text: "По желанию загрузите фото человека и впишите надписи — имя, дату, крепость, поздравление. Всё это будет вписано в рисунок этикетки, а не приклеено поверх.",
  },
  {
    icon: Download,
    title: "Доработайте и скачайте",
    text: "Через пару минут готовая этикетка перед вами. Что-то не так — напишите своими словами, что поправить (до 3 правок, по 5 ₽; неудачную правку можно отменить бесплатно). Затем скачайте и распечатайте сами или отправьте файл в типографию.",
  },
];

const points: { icon: typeof Wand2; title: string; text: string }[] = [
  {
    icon: ImagePlus,
    title: "Любое фото из личного альбома",
    text: "Портрет именинника, кадр со свадьбы, семейное фото с дачи — Фото аккуратно вписывается в композицию этикетки и оформляется под выбранный стиль, от акварели до строгой графики.",
  },
  {
    icon: Type,
    title: "Любые надписи, любые шрифты",
    text: "Имя, дата, поздравление, крепость, шуточная подпись — текст ложится в композицию в подходящем по духу шрифте, а не приклеивается поверх готовой картинки как чужеродная наклейка.",
  },
  {
    icon: Sparkles,
    title: "Сюжет и декор под повод",
    text: "День рождения, Новый год, юбилей, просто подарок другу — опишите событие — и программа сама подберёт уместные элементы оформления: от растительных орнаментов до праздничной атрибутики.",
  },
];

export default function LabelIntroPage() {
  const { data: examples } = trpc.labelExample.list.useQuery();
  const { data: occasions } = trpc.labelOccasion.list.useQuery();
  const [lightbox, setLightbox] = useState<LabelLightboxItem | null>(null);

  return (
    <div className="min-h-screen" style={{ background: "var(--bg-primary)" }}>
      <PageHero
        icon={Tag}
        badgeText="Этикетка"
        title={<>Время стандартных наклеек <span style={{ color: "var(--accent)" }}>прошло</span></>}
        subtitle="Раньше оформление домашнего напитка заканчивалось походом в магазин за пачкой одинаковых бланков. С развитием технологий наступила эпоха разнообразия и индивидуальности — теперь каждая бутылка может получить свою собственную, единственную в своём роде этикетку, созданную специально под вкус, повод и настроение."
      />
      <div className="text-center py-10">
        <Link
          to="/label/generate"
          className="group inline-flex items-center gap-2 rounded-xl px-7 py-3.5 font-medium text-white transition-all hover:scale-105"
          style={{ background: "var(--accent)", fontFamily: "var(--font-body)" }}
        >
          Создать свою этикетку
          <ArrowRight size={18} className="transition-transform group-hover:translate-x-1" />
        </Link>
      </div>

      {/* Поводы — внутренние разделы со своими сюжетами и примерами */}
      <section className="py-16 sm:py-20" style={{ background: "var(--bg-secondary)" }}>
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <h2 className="text-2xl sm:text-3xl font-bold text-center mb-4" style={{ color: "var(--text-primary)", fontFamily: "var(--font-heading)" }}>
            Для какого повода этикетка?
          </h2>
          <p className="text-base text-center max-w-2xl mx-auto mb-12" style={{ color: "var(--text-secondary)", fontFamily: "var(--font-body)", lineHeight: 1.7 }}>
            Выберите повод — найдёте готовые сюжеты, примеры и подсказки, что написать на этикетке.
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
            {(occasions ?? []).map((o) => (
              <Link
                key={o.slug}
                to={`/label/povod/${o.slug}`}
                className="group rounded-2xl p-5 transition-transform hover:scale-[1.02]"
                style={{ background: "var(--bg-card)", border: "1px solid var(--border)" }}
              >
                <h3 className="text-lg font-bold mb-1" style={{ color: "var(--text-primary)", fontFamily: "var(--font-heading)" }}>{o.name}</h3>
                <p className="text-sm mb-3" style={{ color: "var(--text-secondary)", fontFamily: "var(--font-body)", lineHeight: 1.5 }}>{o.tagline}</p>
                <span className="inline-flex items-center gap-1 text-sm font-medium" style={{ color: "var(--accent)", fontFamily: "var(--font-body)" }}>
                  Идеи и примеры <ArrowRight size={14} className="transition-transform group-hover:translate-x-1" />
                </span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* Как это работает — 3 шага */}
      <section className="py-16 sm:py-20">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <h2 className="text-2xl sm:text-3xl font-bold text-center mb-4" style={{ color: "var(--text-primary)", fontFamily: "var(--font-heading)" }}>
            Как это работает
          </h2>
          <p className="text-base text-center max-w-2xl mx-auto mb-12" style={{ color: "var(--text-secondary)", fontFamily: "var(--font-body)", lineHeight: 1.7 }}>
            Три простых шага — от задумки до готового файла.
          </p>
          <div className="grid sm:grid-cols-3 gap-6">
            {steps.map((s, i) => {
              const Icon = s.icon;
              return (
                <div key={s.title} className="rounded-2xl p-6 relative" style={{ background: "var(--bg-card)", border: "1px solid var(--border)" }}>
                  <div
                    className="absolute top-5 right-5 text-3xl font-bold"
                    style={{ color: "var(--surface)", fontFamily: "var(--font-heading)" }}
                  >
                    {i + 1}
                  </div>
                  <div className="w-12 h-12 rounded-xl flex items-center justify-center mb-4" style={{ background: "var(--surface)" }}>
                    <Icon size={22} style={{ color: "var(--accent)" }} />
                  </div>
                  <h3 className="text-lg font-bold mb-2" style={{ color: "var(--text-primary)", fontFamily: "var(--font-heading)" }}>
                    {s.title}
                  </h3>
                  <p className="text-base" style={{ color: "var(--text-secondary)", fontFamily: "var(--font-body)", lineHeight: 1.7 }}>
                    {s.text}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Примеры — подняты выше тезисов, чтобы результат был виден сразу */}
      {examples && examples.length > 0 && (
        <section className="py-16 sm:py-20" style={{ background: "var(--bg-secondary)" }}>
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
            <h2 className="text-2xl sm:text-3xl font-bold text-center mb-4" style={{ color: "var(--text-primary)", fontFamily: "var(--font-heading)" }}>
              Примеры этикеток
            </h2>
            <p className="text-base text-center max-w-2xl mx-auto mb-12" style={{ color: "var(--text-secondary)", fontFamily: "var(--font-body)", lineHeight: 1.7 }}>
              Несколько готовых этикеток для вдохновения — нажмите на любую, чтобы посмотреть крупнее
              и увидеть, как она была описана.
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
              {examples.map((ex) => (
                <button
                  key={ex.id}
                  type="button"
                  onClick={() => setLightbox({ imageUrl: ex.imageUrl, title: ex.title, prompt: ex.prompt })}
                  className="text-left rounded-xl overflow-hidden transition-transform hover:scale-[1.02]"
                  style={{ background: "var(--bg-card)", border: "1px solid var(--border)" }}
                >
                  <div className="w-full h-48" style={{ background: "var(--surface)" }}>
                    <img loading="lazy" src={ex.imageUrl} alt={ex.title ?? "Пример этикетки"} className="w-full h-full object-contain" />
                  </div>
                  {ex.title && (
                    <div className="px-3 py-2">
                      <p className="text-sm font-medium truncate" style={{ color: "var(--text-primary)", fontFamily: "var(--font-body)" }}>{ex.title}</p>
                    </div>
                  )}
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Три тезиса — что можно сделать с этикеткой */}
      <section className="py-16 sm:py-20">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <h2 className="text-2xl sm:text-3xl font-bold text-center mb-4" style={{ color: "var(--text-primary)", fontFamily: "var(--font-heading)" }}>
            Что можно сделать с этикеткой
          </h2>
          <p className="text-base text-center max-w-2xl mx-auto mb-12" style={{ color: "var(--text-secondary)", fontFamily: "var(--font-body)", lineHeight: 1.7 }}>
            Каждый может заказать этикетку по своему вкусу — под любое событие или с портретом
            любого близкого человека.
          </p>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {points.map((p) => {
              const Icon = p.icon;
              return (
                <div key={p.title} className="rounded-2xl p-6" style={{ background: "var(--bg-card)", border: "1px solid var(--border)" }}>
                  <div className="w-12 h-12 rounded-xl flex items-center justify-center mb-4" style={{ background: "var(--surface)" }}>
                    <Icon size={22} style={{ color: "var(--accent)" }} />
                  </div>
                  <h3 className="text-lg font-bold mb-2" style={{ color: "var(--text-primary)", fontFamily: "var(--font-heading)" }}>
                    {p.title}
                  </h3>
                  <p className="text-base" style={{ color: "var(--text-secondary)", fontFamily: "var(--font-body)", lineHeight: 1.7 }}>
                    {p.text}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Финальный CTA */}
      <section className="py-16 sm:py-20 text-center">
        <div className="max-w-2xl mx-auto px-4 sm:px-6 lg:px-8">
          <h2 className="text-2xl sm:text-3xl font-bold mb-4" style={{ color: "var(--text-primary)", fontFamily: "var(--font-heading)" }}>
            Готовы попробовать?
          </h2>
          <p className="text-base mb-8" style={{ color: "var(--text-secondary)", fontFamily: "var(--font-body)", lineHeight: 1.7 }}>
            Опишите желаемый стиль, при желании загрузите фото, впишите текст — и получите готовую
            этикетку. Первая этикетка — бесплатно, дальше 10 ₽ с баланса личного кабинета.
          </p>
          <Link
            to="/label/generate"
            className="group inline-flex items-center gap-2 rounded-xl px-7 py-3.5 font-medium text-white transition-all hover:scale-105"
            style={{ background: "var(--accent)", fontFamily: "var(--font-body)" }}
          >
            Создать свою этикетку
            <ArrowRight size={18} className="transition-transform group-hover:translate-x-1" />
          </Link>
        </div>
      </section>

      <LabelExampleLightbox item={lightbox} onClose={() => setLightbox(null)} />
    </div>
  );
}
