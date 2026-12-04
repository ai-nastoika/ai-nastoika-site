import { X } from "lucide-react";

export type LabelLightboxItem = { imageUrl: string; title: string | null; prompt: string };

/* Крупный просмотр примера этикетки с описанием, по которому она была создана.
   Общий для вводной страницы /label и страниц поводов /label/povod/<slug>. */
export default function LabelExampleLightbox({ item, onClose }: { item: LabelLightboxItem | null; onClose: () => void }) {
  if (!item) return null;
  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-6 cursor-zoom-out"
      style={{ background: "rgba(0,0,0,0.85)" }}
    >
      <div className="max-w-lg w-full flex flex-col items-center" onClick={(e) => e.stopPropagation()}>
        <img
          src={item.imageUrl}
          alt={item.title ?? "Пример этикетки — крупно"}
          className="max-w-full max-h-[70vh] rounded-lg"
          style={{ objectFit: "contain", boxShadow: "0 20px 60px rgba(0,0,0,0.5)" }}
        />
        <div className="mt-4 w-full rounded-xl p-4" style={{ background: "var(--bg-card)" }}>
          {item.title && (
            <p className="text-base font-bold mb-1" style={{ color: "var(--text-primary)", fontFamily: "var(--font-heading)" }}>
              {item.title}
            </p>
          )}
          <p className="text-sm" style={{ color: "var(--text-secondary)", fontFamily: "var(--font-body)", lineHeight: 1.6 }}>
            <span style={{ color: "var(--text-muted)" }}>Описание: </span>{item.prompt}
          </p>
        </div>
      </div>
      <button
        onClick={onClose}
        className="absolute top-5 right-5 w-10 h-10 rounded-full flex items-center justify-center text-white text-2xl"
        style={{ background: "rgba(255,255,255,0.15)" }}
        aria-label="Закрыть"
      >
        <X size={20} />
      </button>
    </div>
  );
}
