import { Link } from "react-router";
import { MessageCircle } from "lucide-react";
import { trpc } from "@/providers/trpc";
import { ShotGlassIcon, RATING_COLORS, RATING_LABELS } from "@/components/ShotGlassRating";

/* Свежие отзывы к рецептам — компактными плитками, как мини-карточки заведений
   на карте: маленькая картинка, название рецепта, оценка-рюмка, автор и начало
   текста. Стоит на главной между «Популярными» и «Последними добавленными».
   Пока отзывов мало, блок не показываем, чтобы не было полупустой секции. */

function timeAgo(date: Date | string): string {
  const diffMin = Math.max(0, Math.round((Date.now() - new Date(date).getTime()) / 60000));
  if (diffMin < 60) return diffMin < 2 ? "только что" : `${diffMin} мин назад`;
  const h = Math.round(diffMin / 60);
  if (h < 24) return `${h} ч назад`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d} дн назад`;
  return new Date(date).toLocaleDateString("ru-RU", { day: "numeric", month: "long" });
}

export default function LatestReviews() {
  const { data, isLoading } = trpc.comment.latestReviews.useQuery(undefined, { staleTime: 60_000 });
  if (isLoading || !data || data.length < 3) return null;
  // Сетка по три в ряд: показываем 3 или 6 плиток, чтобы не было «хвоста» из одной.
  const items = data.length >= 6 ? data.slice(0, 6) : data.slice(0, 3);

  return (
    <section className="py-14 sm:py-16" style={{ background: "var(--surface)" }} aria-labelledby="latest-reviews-title">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="mb-8">
          <div
            className="inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-sm font-medium mb-3"
            style={{ background: "var(--bg-card)", color: "var(--accent)", border: "1px solid var(--border)", fontFamily: "var(--font-body)" }}
          >
            <MessageCircle size={16} />
            Живые отзывы
          </div>
          <h2 id="latest-reviews-title" className="text-2xl sm:text-3xl font-bold mb-1" style={{ color: "var(--text-primary)", fontFamily: "var(--font-heading)" }}>
            Что говорят о рецептах
          </h2>
          <p className="text-base" style={{ color: "var(--text-secondary)", fontFamily: "var(--font-body)" }}>
            Свежие отзывы тех, кто уже попробовал
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {items.map((r) => (
            <Link
              key={r.id}
              to={`/recipe/${r.recipeSlug}`}
              className="group flex min-w-0 gap-3 rounded-2xl p-3 transition-all hover:shadow-lg hover:-translate-y-0.5"
              style={{ background: "var(--bg-card)", border: "1px solid var(--border)" }}
            >
              <img
                loading="lazy"
                src={r.recipeImage ?? "/recipe-cherry.jpg"}
                alt=""
                width={64}
                height={64}
                className="h-16 w-16 shrink-0 rounded-xl object-cover"
              />
              <div className="min-w-0 flex-1">
                <div className="flex min-w-0 items-start justify-between gap-2">
                  <div className="min-w-0 truncate font-semibold group-hover:underline" style={{ color: "var(--text-primary)", fontFamily: "var(--font-body)" }}>
                    {r.recipeTitle}
                  </div>
                  <span className="shrink-0" title={RATING_LABELS[r.rating]} style={{ color: RATING_COLORS[r.rating] }}>
                    <ShotGlassIcon tier={r.rating} size={22} />
                  </span>
                </div>
                <p
                  className="mt-0.5 text-sm"
                  style={{
                    color: "var(--text-secondary)",
                    fontFamily: "var(--font-body)",
                    display: "-webkit-box",
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: "vertical",
                    overflow: "hidden",
                    overflowWrap: "anywhere",
                  }}
                >
                  «{r.text}»
                </p>
                <div className="mt-1 text-xs" style={{ color: "var(--text-muted)", fontFamily: "var(--font-body)" }}>
                  {r.author} · {timeAgo(r.createdAt)}
                </div>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}
