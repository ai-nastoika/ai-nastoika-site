import { Link } from "react-router";

/** Показывается для несуществующих адресов (сервер при этом отвечает 404). */
export default function NotFoundPage() {
  return (
    <main className="max-w-xl mx-auto px-6 py-24 text-center">
      <h1 className="text-3xl sm:text-4xl font-bold mb-4" style={{ color: "var(--text-primary)", fontFamily: "var(--font-heading)" }}>
        Страница не найдена
      </h1>
      <p className="text-base mb-8" style={{ color: "var(--text-secondary)", fontFamily: "var(--font-body)", lineHeight: 1.7 }}>
        Возможно, адрес набран с ошибкой, или рецепт уже удалён. Загляните в каталог — там много интересного.
      </p>
      <div className="flex gap-3 justify-center flex-wrap">
        <Link to="/recipes" className="inline-flex items-center rounded-lg px-5 py-2.5 text-sm font-medium" style={{ background: "var(--accent)", color: "#fff" }}>
          К рецептам
        </Link>
        <Link to="/" className="inline-flex items-center rounded-lg px-5 py-2.5 text-sm font-medium" style={{ border: "1px solid var(--border)", color: "var(--text-primary)" }}>
          На главную
        </Link>
      </div>
    </main>
  );
}
