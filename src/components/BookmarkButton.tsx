import { useEffect, useState } from "react";
import { Star } from "lucide-react";

/* Кнопка "Добавить сайт в избранное браузера".
   Браузеры не разрешают сайтам добавлять закладки программно (ни Chrome,
   ни Firefox, ни Safari), поэтому кнопка показывает короткую подсказку
   под текущую платформу пользователя: Ctrl+D / ⌘+D на компьютере,
   меню браузера на телефоне. */

function getHint(): string {
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  const isIOS = /iPhone|iPad|iPod/i.test(ua);
  const isAndroid = /Android/i.test(ua);
  const isMac = /Macintosh|Mac OS X/i.test(ua) && !isIOS;
  if (isIOS) return "В Safari нажмите «Поделиться» (квадрат со стрелкой) → «Добавить в закладки».";
  if (isAndroid) return "В браузере откройте меню (⋮) и нажмите ☆ «Добавить в закладки».";
  return isMac ? "Нажмите ⌘ + D — сайт добавится в закладки браузера." : "Нажмите Ctrl + D — сайт добавится в закладки браузера.";
}

export default function BookmarkButton() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => setOpen(false), 7000);
    return () => clearTimeout(t);
  }, [open]);

  return (
    <span className="relative inline-flex">
      <button onClick={() => setOpen((v) => !v)} className="flex items-center gap-1 transition-opacity hover:opacity-70" aria-expanded={open}>
        <Star size={16} style={{ color: "var(--accent)" }} /> В избранное
      </button>
      {open && (
        <span
          role="status"
          className="absolute bottom-full left-1/2 mb-2 w-64 -translate-x-1/2 rounded-xl px-3 py-2 text-sm text-left shadow-lg z-20"
          style={{ background: "var(--bg-card)", border: "1px solid var(--border)", color: "var(--text-primary)", fontFamily: "var(--font-body)" }}
        >
          {getHint()}
        </span>
      )}
    </span>
  );
}
