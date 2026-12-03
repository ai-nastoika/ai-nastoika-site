import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Share2, Link2, Download, Check } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { saveImage } from "@/lib/saveImage";

/**
 * «Поделиться рецептом»: скромная строка с кнопкой, мини-окно с QR-кодом,
 * ссылкой и скачиванием; в печатной версии — QR «Рецепт онлайн».
 * QR строится в браузере и ведёт на чистый адрес рецепта (без ?autostart и пр.),
 * поэтому не зависит от того, как страницу открыли.
 */

function recipeUrl(slug: string): string {
  return `${window.location.origin}/recipe/${encodeURIComponent(slug)}`;
}

async function makeQr(url: string, size: number): Promise<string> {
  return QRCode.toDataURL(url, { width: size, margin: 2, errorCorrectionLevel: "M", color: { dark: "#1a1a1a", light: "#ffffff" } });
}

/** Картинка для сохранения: QR + название рецепта + подпись сайта. */
async function buildShareCard(url: string, title: string): Promise<string> {
  const qr = new Image();
  qr.src = await makeQr(url, 600);
  await new Promise<void>((res, rej) => { qr.onload = () => res(); qr.onerror = () => rej(new Error("qr")); });
  const W = 720, H = 880;
  const canvas = document.createElement("canvas");
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, W, H);
  ctx.drawImage(qr, 60, 40, 600, 600);
  ctx.fillStyle = "#1a1a1a"; ctx.textAlign = "center";
  // название — до двух строк по ширине
  ctx.font = "bold 40px Georgia, serif";
  const words = title.split(/\s+/); const lines: string[] = []; let cur = "";
  for (const w of words) {
    const t = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(t).width > W - 100 && cur) { lines.push(cur); cur = w; } else cur = t;
  }
  if (cur) lines.push(cur);
  const shown = lines.slice(0, 2);
  if (lines.length > 2) shown[1] = shown[1].replace(/\s*\S*$/, "") + "…";
  shown.forEach((l, i) => ctx.fillText(l, W / 2, 700 + i * 48));
  ctx.font = "28px sans-serif"; ctx.fillStyle = "#8B4513";
  ctx.fillText("Ай, настойка! · ai-nastoika.ru", W / 2, H - 40);
  return canvas.toDataURL("image/png");
}

export default function RecipeShare({ title, slug }: { title: string; slug: string }) {
  const [open, setOpen] = useState(false);
  const [qr, setQr] = useState<string | null>(null);
  const [printQr, setPrintQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [saveNote, setSaveNote] = useState("");
  const url = typeof window !== "undefined" ? recipeUrl(slug) : "";

  // QR для печати готовим заранее; для окна — при открытии (одинаковый, берём тот же)
  useEffect(() => {
    let alive = true;
    makeQr(url, 400).then((d) => { if (alive) { setPrintQr(d); setQr(d); } }).catch(() => {});
    return () => { alive = false; };
  }, [url]);

  async function share() {
    if (navigator.share) {
      try { await navigator.share({ title, text: `${title} — рецепт на «Ай, настойка!»`, url }); } catch { /* отмена */ }
      return;
    }
    await copy();
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* буфер недоступен */ }
  }

  async function download() {
    setSaveNote("");
    try {
      const card = await buildShareCard(url, title);
      const r = await saveImage(card, `qr-${slug}.png`);
      if (r === "failed") setSaveNote("Не получилось сохранить — сделайте скриншот QR-кода.");
    } catch {
      setSaveNote("Не получилось сохранить — сделайте скриншот QR-кода.");
    }
  }

  const btn = "inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium transition-all hover:opacity-90";

  return (
    <>
      {/* Экран: одна скромная строка */}
      <section className="mb-14 print:hidden">
        <div className="flex items-center justify-between gap-3 flex-wrap rounded-xl px-4 py-3" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
          <span className="text-base" style={{ color: "var(--text-secondary)", fontFamily: "var(--font-body)" }}>
            Понравился рецепт? Отправьте другу ссылкой или QR-кодом
          </span>
          <button onClick={() => setOpen(true)} className={btn} style={{ background: "var(--accent)", color: "#fff", fontFamily: "var(--font-body)" }}>
            <Share2 size={16} /> Поделиться
          </button>
        </div>
      </section>

      {/* Печать: QR «Рецепт онлайн» */}
      <section className="hidden print:flex items-center gap-4 mb-8" style={{ breakInside: "avoid" }}>
        {printQr && <img src={printQr} alt="QR-код рецепта" style={{ width: "28mm", height: "28mm" }} />}
        <div style={{ fontFamily: "var(--font-body)" }}>
          <div style={{ fontWeight: 700 }}>Рецепт онлайн</div>
          <div style={{ fontSize: "0.85em", wordBreak: "break-all" }}>{url}</div>
        </div>
      </section>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Поделиться рецептом</DialogTitle>
            <DialogDescription>Наведите камеру телефона на QR-код — рецепт откроется сразу.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col items-center gap-4">
            {qr ? (
              <img src={qr} alt="QR-код рецепта" className="rounded-lg" style={{ width: 220, height: 220, background: "#fff", border: "1px solid var(--border)" }} />
            ) : (
              <div style={{ width: 220, height: 220 }} />
            )}
            <p className="text-xs break-all text-center" style={{ color: "var(--text-muted)" }}>{url}</p>
            <div className="grid grid-cols-1 gap-2 w-full">
              <button onClick={share} className={btn} style={{ background: "var(--accent)", color: "#fff" }}>
                <Share2 size={16} /> Поделиться…
              </button>
              <button onClick={copy} className={btn} style={{ border: "1px solid var(--border)", color: "var(--text-primary)" }}>
                {copied ? <Check size={16} /> : <Link2 size={16} />} {copied ? "Ссылка скопирована" : "Копировать ссылку"}
              </button>
              <button onClick={download} className={btn} style={{ border: "1px solid var(--border)", color: "var(--text-primary)" }}>
                <Download size={16} /> Скачать QR
              </button>
            </div>
            {saveNote && <p className="text-xs text-center" style={{ color: "#dc2626" }}>{saveNote}</p>}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
