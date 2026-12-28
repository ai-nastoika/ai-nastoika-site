import { useEffect, useRef } from "react";
import { Link } from "react-router";
import { ArrowRight, Gift, Snowflake } from "lucide-react";

/**
 * Праздничный раздел — самый первый блок главной страницы.
 *
 * Включается и выключается переключателем в админке (настройка holiday_hero).
 * Содержимое задано здесь, в HOLIDAY: под каждое событие меняем тексты, кнопки
 * и картинку в этом объекте. Например, для 8 Марта — другой заголовок, фото в
 * /public и ссылка на /label/povod/8-marta.
 */
const HOLIDAY = {
  badge: "С наступающим 2027 годом!",
  title: "Пусть новый год будет с хорошим вкусом",
  text:
    "Команда «Ай, настойка!» поздравляет вас и желает тёплого стола, тихих вечеров и добрых друзей рядом. " +
    "Ягоды, пряности и немного терпения — и к празднику у вас в графине своё, домашнее. " +
    "Загляните в рецепты для праздничного стола или сделайте подарочную этикетку со своим поздравлением.",
  image: "/tasting-flight.png",
  imageAlt: "Праздничный стол: графин и рюмки с домашними настойками, вишня, мята и корица",
  imageCaption: "2027",
  buttons: [
    { label: "Рецепты к празднику", to: "/recipes", primary: true },
    { label: "Этикетка в подарок", to: "/label/povod/novyj-god", primary: false },
  ],
  note: "Отдыхайте ответственно. Сайт для лиц старше 18 лет; чрезмерное употребление алкоголя вредит здоровью.",
};

/* ─── Гирлянда: провисающий провод и лампочки, мигающие по очереди ─── */
const ARCS = 4;
const BULBS_PER_ARC = 6;
const SAG = 20; // на сколько провисает провод, px
const BASE = 6; // отступ точек подвеса от верхнего края, px
const COLORS = ["#ff5a5f", "#ffd166", "#4ecdc4", "#6ea8ff", "#ff9ff3"];

function Garland() {
  const bulbs: { left: number; top: number; color: string; delay: number }[] = [];
  for (let k = 0; k < ARCS; k++) {
    for (let j = 0; j <= BULBS_PER_ARC; j++) {
      if (j === 0 && k > 0) continue; // стык дуг — одна лампочка
      const t = j / BULBS_PER_ARC;
      bulbs.push({
        left: ((k + t) / ARCS) * 100,
        top: BASE + 4 * SAG * t * (1 - t) * 0.5,
        color: COLORS[(bulbs.length) % COLORS.length],
        delay: (bulbs.length % 5) * 0.45,
      });
    }
  }
  const path = Array.from({ length: ARCS }, (_, k) => {
    const x0 = (k / ARCS) * 100;
    const x1 = ((k + 1) / ARCS) * 100;
    return `${k === 0 ? `M${x0},${BASE}` : ""} Q${(x0 + x1) / 2},${BASE + SAG} ${x1},${BASE}`;
  }).join(" ");

  return (
    <div className="holiday-garland" aria-hidden="true">
      <svg viewBox={`0 0 100 ${BASE + SAG + 4}`} preserveAspectRatio="none" width="100%" height={BASE + SAG + 4}>
        <path d={path} fill="none" className="holiday-wire" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      </svg>
      {bulbs.map((b, i) => (
        <span
          key={i}
          className="holiday-bulb"
          style={{ left: `${b.left}%`, top: b.top, color: b.color, animationDelay: `${b.delay}s` }}
        />
      ))}
    </div>
  );
}

/* ─── Снег: лёгкий canvas; не рисуется, пока блок не виден, и при «уменьшить анимацию» ─── */
function Snow() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const host = canvas?.parentElement;
    if (!canvas || !host) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    type Flake = { x: number; y: number; r: number; vy: number; sway: number; phase: number; a: number };
    let w = 0;
    let h = 0;
    let flakes: Flake[] = [];
    let raf = 0;
    let visible = true;
    let last = performance.now();
    let color = "#fff";

    // Светлая тема — снежинки голубовато-серые (белые на светлом не видны), тёмная — белые.
    const pickColor = () => {
      const bg = getComputedStyle(document.documentElement).getPropertyValue("--bg-primary").trim();
      const m = /^#([0-9a-f]{6})$/i.exec(bg);
      const lum = m ? (parseInt(m[1].slice(0, 2), 16) * 0.299 + parseInt(m[1].slice(2, 4), 16) * 0.587 + parseInt(m[1].slice(4), 16) * 0.114) : 255;
      color = lum > 140 ? "#8fb0d9" : "#ffffff";
    };
    pickColor();
    const mo = new MutationObserver(pickColor);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

    const make = (initial: boolean): Flake => ({
      x: Math.random() * w,
      y: initial ? Math.random() * h : -10,
      r: 1 + Math.random() * 2.8,
      vy: 18 + Math.random() * 38, // px/сек
      sway: 8 + Math.random() * 18,
      phase: Math.random() * Math.PI * 2,
      a: 0.45 + Math.random() * 0.5,
    });

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      w = host.clientWidth;
      h = host.clientHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.min(110, Math.max(35, Math.round((w * h) / 9000)));
      flakes = Array.from({ length: count }, () => make(true));
    };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (!visible) {
        last = now;
        return;
      }
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      ctx.clearRect(0, 0, w, h);
      for (const f of flakes) {
        f.y += f.vy * dt;
        f.phase += dt * 0.9;
        const x = f.x + Math.sin(f.phase) * f.sway;
        if (f.y > h + 10) Object.assign(f, make(false));
        ctx.globalAlpha = f.a;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(host);
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; });
    io.observe(host);
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      mo.disconnect();
    };
  }, []);

  return <canvas ref={ref} className="absolute inset-0 w-full h-full pointer-events-none" aria-hidden="true" />;
}

export default function HolidayHero() {
  return (
    <section className="holiday-hero relative overflow-hidden" aria-label={HOLIDAY.badge}>
      <style>{CSS}</style>
      <div className="holiday-glow holiday-glow-a" aria-hidden="true" />
      <div className="holiday-glow holiday-glow-b" aria-hidden="true" />
      <Snow />
      <Garland />

      <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-16 pb-12 lg:pt-20 lg:pb-16">
        <div className="grid lg:grid-cols-2 gap-10 lg:gap-14 items-center">
          <div>
            <div className="holiday-badge">
              <Snowflake size={18} />
              {HOLIDAY.badge}
            </div>

            <h2 className="holiday-title">{HOLIDAY.title}</h2>
            <p className="holiday-text">{HOLIDAY.text}</p>

            <div className="flex flex-wrap gap-3">
              {HOLIDAY.buttons.map((b) => (
                <Link
                  key={b.to}
                  to={b.to}
                  className={`holiday-btn ${b.primary ? "holiday-btn-primary" : "holiday-btn-ghost"}`}
                >
                  {b.primary ? <ArrowRight size={18} /> : <Gift size={18} />}
                  {b.label}
                </Link>
              ))}
            </div>

            <p className="holiday-note">{HOLIDAY.note}</p>
          </div>

          <div className="relative">
            <div className="holiday-photo">
              <img src={HOLIDAY.image} alt={HOLIDAY.imageAlt} width={1200} height={669} className="w-full h-auto block" />
              <div className="holiday-bokeh" aria-hidden="true" />
            </div>
            <div className="holiday-year" aria-hidden="true">{HOLIDAY.imageCaption}</div>
          </div>
        </div>
      </div>
    </section>
  );
}

const CSS = `
.holiday-hero{background:linear-gradient(180deg,var(--bg-primary) 0%,var(--surface) 100%);color:var(--text-primary);min-height:420px;border-bottom:1px solid var(--border)}
.holiday-glow{position:absolute;border-radius:9999px;filter:blur(80px);opacity:.18;pointer-events:none}
.holiday-glow-a{width:340px;height:340px;background:var(--accent-light);top:-120px;right:8%}
.holiday-glow-b{width:300px;height:300px;background:var(--accent);bottom:-140px;left:-60px}
.holiday-garland{position:absolute;left:0;right:0;top:0;height:34px;pointer-events:none;z-index:2}
.holiday-garland svg{position:absolute;inset:0}
.holiday-wire{stroke:var(--text-muted)}
.holiday-bulb{position:absolute;width:9px;height:13px;margin-left:-4.5px;border-radius:50% 50% 55% 55%;background:currentColor;
  box-shadow:0 0 8px 2px currentColor;animation:holiday-twinkle 2.2s ease-in-out infinite}
.holiday-bulb::before{content:"";position:absolute;left:2px;top:-4px;width:5px;height:5px;background:var(--text-muted);border-radius:1px}
@keyframes holiday-twinkle{0%,100%{opacity:1;filter:brightness(1.1)}50%{opacity:.4;filter:brightness(.8)}}
.holiday-badge{display:inline-flex;align-items:center;gap:8px;border-radius:9999px;padding:6px 16px;font-size:.9rem;font-weight:500;margin-bottom:20px;
  background:var(--bg-card);border:1px solid var(--border);color:var(--accent);font-family:var(--font-body)}
.holiday-title{font-family:var(--font-heading);font-weight:700;line-height:1.2;margin-bottom:18px;color:var(--text-primary);
  font-size:clamp(1.75rem,4.2vw,2.75rem)}
.holiday-text{font-family:var(--font-body);line-height:1.75;color:var(--text-secondary);max-width:34rem;margin-bottom:28px;font-size:1.05rem}
.holiday-btn{display:inline-flex;align-items:center;gap:8px;border-radius:12px;padding:10px 20px;font-weight:500;font-family:var(--font-body);
  transition:transform .15s ease}
.holiday-btn:hover{transform:scale(1.05)}
.holiday-btn-primary{background:var(--accent);color:#fff}
.holiday-btn-ghost{background:var(--bg-card);color:var(--text-primary);border:1px solid var(--border)}
.holiday-note{margin-top:22px;font-size:.78rem;color:var(--text-muted);font-family:var(--font-body);max-width:34rem}
.holiday-photo{position:relative;border-radius:16px;overflow:hidden;border:1px solid var(--border);box-shadow:0 20px 50px rgba(0,0,0,.18)}
.holiday-bokeh{position:absolute;inset:0;pointer-events:none;mix-blend-mode:screen;
  background:radial-gradient(circle at 12% 18%,rgba(255,214,120,.45) 0 7px,transparent 8px),
  radial-gradient(circle at 86% 12%,rgba(255,120,140,.4) 0 10px,transparent 11px),
  radial-gradient(circle at 70% 82%,rgba(120,190,255,.35) 0 8px,transparent 9px),
  radial-gradient(circle at 25% 88%,rgba(255,214,120,.35) 0 11px,transparent 12px),
  radial-gradient(circle at 48% 8%,rgba(255,255,255,.3) 0 5px,transparent 6px);
  animation:holiday-bokeh 4s ease-in-out infinite alternate}
@keyframes holiday-bokeh{from{opacity:.55}to{opacity:1}}
.holiday-year{position:absolute;right:-6px;bottom:-16px;padding:6px 18px;border-radius:12px;font-weight:700;font-size:1.5rem;letter-spacing:.06em;
  color:#fff;background:var(--accent);box-shadow:0 8px 24px rgba(0,0,0,.25);font-family:var(--font-heading)}
@media (prefers-reduced-motion:reduce){.holiday-bulb,.holiday-bokeh{animation:none}}
@media (max-width:640px){.holiday-bulb{width:7px;height:10px;margin-left:-3.5px}}
`;
