import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import PageHero from "@/components/PageHero";
import LabelExampleLightbox, { type LabelLightboxItem } from "@/components/LabelExampleLightbox";
import NotFoundPage from "@/sections/NotFoundPage";
import { trpc } from "@/providers/trpc";
import { Tag, ArrowRight, Lightbulb, Type, Palette } from "lucide-react";

/* ─────────────────────────────────────────────────────────────────────────
   Страница повода для этикетки: /label/povod/<slug>.
   Содержимое — api/lib/labelOccasions.ts (там же правится текст), примеры —
   отобранные в админке с отметкой «повод». «Использовать» у сюжета передаёт
   описание в генератор через состояние роутера (см. LabelGeneratorPage).
   ───────────────────────────────────────────────────────────────────────── */

const H2 = { color: "var(--text-primary)", fontFamily: "var(--font-heading)" } as const;
const BODY = { color: "var(--text-secondary)", fontFamily: "var(--font-body)", lineHeight: 1.7 } as const;

export default function LabelOccasionPage() {
  const { slug = "" } = useParams();
  const navigate = useNavigate();
  const { data: occasion, isLoading } = trpc.labelOccasion.get.useQuery({ slug });
  const { data: allOccasions } = trpc.labelOccasion.list.useQuery();
  const { data: examples } = trpc.labelExample.list.useQuery();
  const [lightbox, setLightbox] = useState<LabelLightboxItem | null>(null);

  // Заголовок вкладки при переходе внутри сайта (при первой загрузке его ставит сервер).
  useEffect(() => {
    if (occasion?.seoTitle) document.title = occasion.seoTitle;
  }, [occasion?.seoTitle]);

  if (isLoading) return <div className="min-h-screen" style={{ background: "var(--bg-primary)" }} />;
  if (!occasion) return <NotFoundPage />;

  // Примеры именно этого повода; пока их нет — общая витрина, чтобы страница не была пустой.
  const own = (examples ?? []).filter((e) => e.occasion === occasion.slug);
  const shown = own.length > 0 ? own : (examples ?? []).slice(0, 8);

  const applyIdea = (brief: string) => navigate("/label/generate", { state: { prefill: { description: brief } } });

  return (
    <div className="min-h-screen" style={{ background: "var(--bg-primary)" }}>
      <PageHero
        icon={Tag}
        badgeText={occasion.name}
        title={occasion.heading}
        subtitle={occasion.intro[0]}
        backTo="/label"
        backLabel="Все этикетки"
      />

      <section className="py-12">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          {occasion.intro.slice(1).map((p) => (
            <p key={p} className="text-base mb-6" style={BODY}>{p}</p>
          ))}
          <Link
            to="/label/generate"
            className="group inline-flex items-center gap-2 rounded-xl px-7 py-3.5 font-medium text-white transition-all hover:scale-105"
            style={{ background: "var(--accent)", fontFamily: "var(--font-body)" }}
          >
            Создать этикетку
            <ArrowRight size={18} className="transition-transform group-hover:translate-x-1" />
          </Link>
        </div>
      </section>

      {/* Готовые сюжеты */}
      <section className="py-14" style={{ background: "var(--bg-secondary)" }}>
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <h2 className="text-2xl sm:text-3xl font-bold text-center mb-3" style={H2}>Готовые сюжеты</h2>
          <p className="text-base text-center max-w-2xl mx-auto mb-10" style={BODY}>
            Выберите подходящий и нажмите «Использовать» — описание окажется в генераторе, останется
            добавить имя и, если хотите, фото.
          </p>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {occasion.ideas.map((idea) => (
              <div key={idea.title} className="rounded-2xl p-5 flex flex-col" style={{ background: "var(--bg-card)", border: "1px solid var(--border)" }}>
                <div className="flex items-center gap-2 mb-2">
                  <Lightbulb size={18} style={{ color: "var(--accent)" }} />
                  <h3 className="text-lg font-bold" style={H2}>{idea.title}</h3>
                </div>
                <p className="text-base flex-1 mb-4" style={BODY}>{idea.brief}</p>
                <button
                  type="button"
                  onClick={() => applyIdea(idea.brief)}
                  className="inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium text-white self-start transition-opacity hover:opacity-90"
                  style={{ background: "var(--accent)", fontFamily: "var(--font-body)" }}
                >
                  Использовать <ArrowRight size={16} />
                </button>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Примеры */}
      {shown.length > 0 && (
        <section className="py-14">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
            <h2 className="text-2xl sm:text-3xl font-bold text-center mb-3" style={H2}>
              {own.length > 0 ? `Примеры: ${occasion.name.toLowerCase()}` : "Примеры этикеток"}
            </h2>
            <p className="text-base text-center max-w-2xl mx-auto mb-10" style={BODY}>
              Нажмите на любую, чтобы посмотреть крупнее и увидеть, как она была описана.
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
              {shown.map((ex) => (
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

      {/* Советы */}
      <section className="py-14" style={{ background: "var(--bg-secondary)" }}>
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 grid md:grid-cols-2 gap-6">
          <div className="rounded-2xl p-6" style={{ background: "var(--bg-card)", border: "1px solid var(--border)" }}>
            <div className="flex items-center gap-2 mb-3">
              <Type size={20} style={{ color: "var(--accent)" }} />
              <h2 className="text-xl font-bold" style={H2}>Что написать на этикетке</h2>
            </div>
            <ul className="space-y-2 list-disc pl-5" style={BODY}>
              {occasion.textTips.map((t) => <li key={t}>{t}</li>)}
            </ul>
          </div>
          <div className="rounded-2xl p-6" style={{ background: "var(--bg-card)", border: "1px solid var(--border)" }}>
            <div className="flex items-center gap-2 mb-3">
              <Palette size={20} style={{ color: "var(--accent)" }} />
              <h2 className="text-xl font-bold" style={H2}>Как выбрать стиль</h2>
            </div>
            <ul className="space-y-2 list-disc pl-5" style={BODY}>
              {occasion.styleTips.map((t) => <li key={t}>{t}</li>)}
            </ul>
          </div>
        </div>
      </section>

      {/* Вопросы */}
      <section className="py-14">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
          <h2 className="text-2xl sm:text-3xl font-bold text-center mb-8" style={H2}>Частые вопросы</h2>
          <div className="space-y-3">
            {occasion.faq.map((f) => (
              <details key={f.q} className="rounded-xl p-4" style={{ background: "var(--bg-card)", border: "1px solid var(--border)" }}>
                <summary className="cursor-pointer font-medium" style={{ color: "var(--text-primary)", fontFamily: "var(--font-body)" }}>{f.q}</summary>
                <p className="mt-3 text-base" style={BODY}>{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* Другие поводы */}
      {allOccasions && allOccasions.length > 1 && (
        <section className="pb-16">
          <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
            <h2 className="text-xl font-bold mb-4" style={H2}>Другие поводы</h2>
            <div className="flex flex-wrap justify-center gap-2">
              {allOccasions.filter((o) => o.slug !== occasion.slug).map((o) => (
                <Link
                  key={o.slug}
                  to={`/label/povod/${o.slug}`}
                  className="rounded-full px-4 py-2 text-sm transition-opacity hover:opacity-80"
                  style={{ background: "var(--surface)", color: "var(--accent)", border: "1px solid var(--border)", fontFamily: "var(--font-body)" }}
                >
                  {o.name}
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}

      <LabelExampleLightbox item={lightbox} onClose={() => setLightbox(null)} />
    </div>
  );
}
