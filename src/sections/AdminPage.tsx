import { useState, useCallback, useRef, type ReactNode } from "react";
import { trpc } from "@/providers/trpc";
import { useNavigate } from "react-router";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Shield, Gavel, Check, X, Eye, Clock, User, AlertCircle, AlertTriangle, Sparkles, Upload, Plus, Trash2, Search, ArrowUpDown, Mail, Reply, ExternalLink, FileText, BarChart3, Pencil, ArrowUp, ArrowDown } from "lucide-react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

/* ═══════════════════════════════════════
   Типы
   ═══════════════════════════════════════ */
type IngredientInput = { name: string; amount?: string; note?: string };
type StepInput = { stepNum: number; title?: string; text: string };
type TrackerStageInput = { stageType: string; title: string; dayOffset: number; repeatEveryDays?: number };

const EMPTY_RECIPE = {
  slug: "", title: "", subtitle: "", category: "sweet", categoryLabel: "",
  heroImage: "", abv: "", time: "", difficulty: "", rating: "",
  reviews: 0, year: "", origin: "", historyTitle: "", historyText: "",
  tastingColor: "", tastingDescription: "", tastingTemp: "", tastingGlass: "",
  tastingPairing: [] as string[], sweet: 0, sour: 0, bitter: 0, spicy: 0, fruity: 0, herbal: 0,
  tips: [] as string[], authorName: "", authorDate: "", featured: false,
  ingredients: [] as IngredientInput[], steps: [] as StepInput[], trackerStages: [] as TrackerStageInput[],
};

const EMPTY_PLACE = {
  slug: "", name: "", city: "", address: "", metro: "", phone: "",
  website: "", yandexUrl: "", lat: "", lng: "", rating: "", reviews: 0, price: "", hours: "", image: "",
  menuFiles: [] as { url: string; name: string }[],
  tags: [] as string[], description: "", infusionsHighlight: "", infusionsSignature: "",
  externalSource: "", externalSummary: "", externalPros: [] as string[], externalCons: [] as string[],
};

const CATEGORIES = [
  { value: "berry",     label: "🫐 Ягодная"      },
  { value: "fruit",     label: "🍎 Фруктовая"    },
  { value: "citrus",    label: "🍋 Цитрусовая"   },
  { value: "herbal",    label: "🌿 Травяная"     },
  { value: "spiced",    label: "🌶️ Пряная"       },
  { value: "bitter",    label: "🌱 Горькая"      },
  { value: "sweet",     label: "🍒 Сладкая"      },
  { value: "honey",     label: "🍯 Медовая"      },
  { value: "coffee",    label: "☕ Кофейная"     },
  { value: "floral",    label: "🌸 Цветочная"    },
  { value: "nut",       label: "🌰 Ореховая"     },
  { value: "root",      label: "🫚 Корневая"     },
  { value: "chocolate", label: "🍫 Шоколадная"   },
  { value: "vegetable", label: "🥬 Овощная"      },
];

const CATEGORY_LABELS: Record<string, string> = {
  berry: "Ягодная", fruit: "Фруктовая", citrus: "Цитрусовая",
  herbal: "Травяная", spiced: "Пряная", bitter: "Горькая",
  sweet: "Сладкая", honey: "Медовая", coffee: "Кофейная",
  floral: "Цветочная", nut: "Ореховая", root: "Корневая",
  chocolate: "Шоколадная", vegetable: "Овощная",
};

const DIFFICULTIES = ["Легко", "Средне", "Сложно"];

/* ═══════════════════════════════════════
   localStorage helpers (fallback when API down)
   ═══════════════════════════════════════ */
const LS_KEY = "local-recipes";

type LocalRecipe = {
  id: number; /* negative = local */
  slug: string;
  title: string;
  subtitle: string | null;
  category: string;
  categoryLabel: string | null;
  heroImage: string | null;
  abv: string | null;
  time: string | null;
  difficulty: string | null;
  rating: string | null;
  reviews: number | null;
  year: string | null;
  origin: string | null;
  historyTitle: string | null;
  historyText: string | null;
  tastingColor: string | null;
  tastingDescription: string | null;
  tastingTemp: string | null;
  tastingGlass: string | null;
  tastingPairing: string[] | null;
  sweet: number | null;
  sour: number | null;
  bitter: number | null;
  spicy: number | null;
  fruity: number | null;
  herbal: number | null;
  tips: string[] | null;
  authorName: string | null;
  authorDate: string | null;
  featured: number | null;
};

function getLocalRecipes(): LocalRecipe[] {
  try {
    const raw = localStorage.getItem(LS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch { return []; }
}

function saveLocalRecipe(data: Omit<LocalRecipe, "id">) {
  const list = getLocalRecipes();
  const id = -(Date.now()); /* negative = local */
  list.unshift({ ...data, id });
  localStorage.setItem(LS_KEY, JSON.stringify(list));
  return id;
}

function deleteLocalRecipe(id: number) {
  const list = getLocalRecipes().filter((r) => r.id !== id);
  localStorage.setItem(LS_KEY, JSON.stringify(list));
}

function jsonArr(val: string): string[] {
  return val.split("\n").map((s) => s.trim()).filter(Boolean);
}
function arrStr(arr?: string[] | null): string {
  return (arr ?? []).join("\n");
}

/* ═══════════════════════════════════════
   AdminPage
   ═══════════════════════════════════════ */
export default function AdminPage() {
  const { isLoggedIn, isLoading, isEditor } = useAuth();

  /* Защита: админы полностью, редакторы — только вкладки Рецепты/Места
     (сами вкладки и запросы к ним внутри AdminPanel уже условны на isAdmin,
     см. ниже). Бэкенд-роутеры остальных вкладок по-прежнему строго adminQuery
     — даже если сюда как-то попадёт не тот tab, запросы 403-нутся сами. */
  if (isLoading) {
    return (
      <main className="min-h-screen flex items-center justify-center" style={{ background: "var(--card-bg)" }}>
        <div className="w-10 h-10 border-4 border-t-transparent rounded-full animate-spin" style={{ borderColor: "var(--accent)", borderTopColor: "transparent" }} />
      </main>
    );
  }

  if (!isLoggedIn || !isEditor) {
    return (
      <main className="min-h-screen flex items-center justify-center px-4" style={{ background: "var(--card-bg)" }}>
        <div className="text-center max-w-md">
          <Shield size={48} className="mx-auto mb-4" style={{ color: "var(--accent)" }} />
          <h1 className="text-2xl font-bold mb-3" style={{ color: "var(--text-primary)", fontFamily: "var(--font-heading)" }}>
            Доступ ограничен
          </h1>
          <p className="text-base mb-6" style={{ color: "var(--text-secondary)", fontFamily: "var(--font-body)", lineHeight: 1.7 }}>
            {isLoggedIn
              ? "Эта страница доступна только администраторам и редакторам проекта."
              : "Войдите в аккаунт администратора или редактора для доступа к этой странице."}
          </p>
          {!isLoggedIn && (
            <a
              href="/login"
              className="inline-flex items-center gap-2 rounded-xl px-6 py-3 text-base font-medium"
              style={{ background: "var(--accent)", color: "#fff", fontFamily: "var(--font-body)" }}
            >
              Войти
            </a>
          )}
        </div>
      </main>
    );
  }

  return <AdminPanel />;
}

/* Переключатель праздничного раздела на главной. Содержимое раздела зашито в
   src/sections/HolidayHero.tsx; здесь только включить/выключить. */
function HolidayHeroToggle() {
  const utils = trpc.useUtils();
  const { data } = trpc.siteSettings.get.useQuery();
  const set = trpc.siteSettings.setHolidayHero.useMutation({
    onSuccess: () => utils.siteSettings.get.invalidate(),
    onError: (err) => alert("Не удалось переключить: " + err.message),
  });
  const on = data?.holidayHero ?? false;
  return (
    <div className="mb-6 flex items-center justify-between gap-4 rounded-xl p-4" style={{ background: "var(--bg-card)", border: "1px solid var(--border)" }}>
      <div>
        <div className="font-semibold" style={{ color: "var(--text-primary)", fontFamily: "var(--font-body)" }}>
          Праздничный раздел на главной
        </div>
        <div className="text-sm" style={{ color: "var(--text-secondary)", fontFamily: "var(--font-body)" }}>
          {on ? "Сейчас показывается первым блоком главной страницы." : "Сейчас выключен — главная выглядит как обычно."}
        </div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label="Праздничный раздел на главной"
        disabled={!data || set.isPending}
        onClick={() => set.mutate({ enabled: !on })}
        className="inline-flex shrink-0 items-center gap-3 rounded-full px-2 py-1.5 text-sm font-medium transition-opacity disabled:opacity-50"
        style={{ background: on ? "var(--accent)" : "var(--surface)", color: on ? "#fff" : "var(--text-secondary)", border: "1px solid var(--border)", fontFamily: "var(--font-body)" }}
      >
        <span className="pl-2">{on ? "Включён" : "Выключен"}</span>
        <span className="relative h-6 w-11 rounded-full" style={{ background: on ? "rgba(255,255,255,.35)" : "var(--border)" }}>
          <span
            className="absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all"
            style={{ left: on ? "22px" : "2px" }}
          />
        </span>
      </button>
    </div>
  );
}

/* Раздел «Рассылка»: предпросмотр письма, тест себе, отправка всем подтверждённым
   пользователям. Текст письма зашит в api/lib/newsletter.ts (под каждое событие свой). */
function NewsletterPanel() {
  const utils = trpc.useUtils();
  const [showPreview, setShowPreview] = useState(false);
  const [msg, setMsg] = useState("");
  const [testEmail, setTestEmail] = useState("");
  const info = trpc.newsletter.info.useQuery(undefined, { refetchInterval: (q) => (q.state.data?.running ? 2000 : false) });
  const preview = trpc.newsletter.preview.useQuery(undefined, { enabled: showPreview });
  const test = trpc.newsletter.sendTest.useMutation({
    onSuccess: (r) => setMsg(`Тестовое письмо отправлено на ${r.to}. Проверьте «Входящие» и «Спам».`),
    onError: (e) => setMsg("Ошибка: " + e.message),
  });
  const sendAll = trpc.newsletter.sendAll.useMutation({
    onSuccess: () => {
      setMsg("Рассылка запущена. Страница сама обновляет счётчики.");
      utils.newsletter.info.invalidate();
    },
    onError: (e) => setMsg("Ошибка: " + e.message),
  });
  const d = info.data;
  const card = { background: "var(--bg-card)", border: "1px solid var(--border)" } as const;
  const btn = "rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-50";

  return (
    <div className="mb-6 rounded-xl p-4" style={card}>
      <div className="font-semibold" style={{ color: "var(--text-primary)", fontFamily: "var(--font-body)" }}>
        Рассылка: поздравление с Новым годом и Рождеством
      </div>
      <div className="mt-1 text-sm" style={{ color: "var(--text-secondary)", fontFamily: "var(--font-body)" }}>
        {d ? (
          <>
            Получат: <b>{d.pending}</b> · уже отправлено: <b>{d.sent}</b> · с ошибкой: <b>{d.failed}</b> · отписались: <b>{d.optedOut}</b> · без подтверждённой почты: <b>{d.unverified}</b>
            {d.running && <span> · <b>идёт отправка…</b></span>}
          </>
        ) : (
          "Загрузка…"
        )}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input
          type="email"
          value={testEmail}
          onChange={(e) => setTestEmail(e.target.value)}
          placeholder="Куда отправить тест (пусто — на почту вашего аккаунта)"
          className="min-w-0 flex-1 rounded-lg px-3 py-2 text-sm"
          style={{ background: "var(--surface)", border: "1px solid var(--border)", color: "var(--text-primary)", minWidth: 240 }}
        />
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className={btn} style={{ background: "var(--surface)", border: "1px solid var(--border)", color: "var(--text-primary)" }} onClick={() => setShowPreview((v) => !v)}>
          {showPreview ? "Скрыть предпросмотр" : "Предпросмотр письма"}
        </button>
        <button type="button" className={btn} style={{ background: "var(--surface)", border: "1px solid var(--border)", color: "var(--text-primary)" }} disabled={test.isPending} onClick={() => { setMsg(""); test.mutate({ email: testEmail.trim() || undefined }); }}>
          {test.isPending ? "Отправляю…" : "Отправить тест"}
        </button>
        <button
          type="button"
          className={btn}
          style={{ background: "var(--accent)", color: "#fff" }}
          disabled={!d || d.running || d.pending === 0 || sendAll.isPending}
          onClick={() => {
            if (window.confirm(`Отправить письмо ${d?.pending} получателям? Отменить рассылку после запуска нельзя.`)) {
              setMsg("");
              sendAll.mutate({ confirm: true });
            }
          }}
        >
          Разослать всем ({d?.pending ?? "…"})
        </button>
      </div>
      {msg && <div className="mt-2 text-sm" style={{ color: "var(--text-secondary)", fontFamily: "var(--font-body)" }}>{msg}</div>}
      {showPreview && (
        <div className="mt-3">
          {preview.data ? (
            <iframe title="Предпросмотр письма" srcDoc={preview.data.html} className="w-full rounded-lg" style={{ height: 720, border: "1px solid var(--border)", background: "#faf6f0" }} />
          ) : (
            <div className="text-sm" style={{ color: "var(--text-secondary)" }}>Загрузка…</div>
          )}
        </div>
      )}
    </div>
  );
}

function AdminPanel() {
  const { isAdmin } = useAuth();
  const utils = trpc.useUtils();
  const [tab, setTab] = useState("recipes");
  const [localRecipes, setLocalRecipes] = useState<LocalRecipe[]>(getLocalRecipes);
  const [saveNotice, setSaveNotice] = useState("");

  /* Queries */
  // Полные списки грузим только для открытой вкладки. Раньше ради цифр в названиях
  // вкладок ("Пользователи (57)") при открытии админки скачивались списки ВСЕХ
  // вкладок сразу — теперь цифры приходят одним лёгким запросом adminStats.tabCounts,
  // а вкладки "Модерация заведений", "Пользователи" и т.п. грузят свои списки сами,
  // когда их открыли (их TabsContent не монтируется, пока вкладка не выбрана).
  // recipe.list и place.list — публичные, доступны и editor'у без проблем.
  const { data: apiRecipes, isLoading: rLoading } = trpc.recipe.list.useQuery(undefined, { enabled: tab === "recipes" });
  const { data: apiPlaces, isLoading: pLoading } = trpc.place.list.useQuery(undefined, { enabled: tab === "places" });
  // tabCounts доступен editor'у (отдаёт ему только рецепты и места). Всё остальное ниже —
  // вкладки, недоступные editor'у; роутеры на бэкенде строго adminQuery, поэтому без
  // enabled: isAdmin editor получил бы 403 при каждом открытии страницы.
  const { data: tabCounts } = trpc.adminStats.tabCounts.useQuery();

  const { data: aiHealth } = trpc.adminStats.aiHealth.useQuery(undefined, { refetchInterval: 60_000, enabled: isAdmin });
  const { data: imageHealth } = trpc.adminStats.imageHealth.useQuery(undefined, { refetchInterval: 60_000, enabled: isAdmin });
  const { data: visitStats } = trpc.adminStats.visitStats.useQuery(undefined, { refetchInterval: 60_000, enabled: isAdmin });

  /* Merge: API first, then local, then fallback */
  const recipes = [
    ...(apiRecipes ?? []),
    ...localRecipes.filter((lr) => !(apiRecipes ?? []).some((ar) => ar.slug === lr.slug)),
  ];
  const displayRecipes = recipes;
  const places = apiPlaces ?? [];

  /* Mutations */
  const deleteRecipe = trpc.recipe.delete.useMutation({
    onSuccess: () => utils.recipe.list.invalidate(),
  });
  const deletePlace = trpc.place.delete.useMutation({
    onSuccess: () => utils.place.list.invalidate(),
  });
  const checkWebsitesNow = trpc.place.checkWebsitesNow.useMutation({
    onSuccess: (result) => {
      utils.place.list.invalidate();
      alert(`Проверено: ${result.checked}\nДоступно: ${result.ok}\nНедоступно: ${result.unreachable}`);
    },
    onError: (err) => {
      alert("Ошибка проверки сайтов: " + err.message);
    },
  });
  const upsertRecipe = trpc.recipe.upsert.useMutation({
    onSuccess: () => { utils.recipe.list.invalidate(); setRecipeOpen(false); resetRecipe(); setSaveNotice(""); },
    onError: (_err, variables) => {
      /* API down — save to localStorage */
      const data = variables as Record<string, unknown>;
      saveLocalRecipe({
        slug: String(data.slug ?? ""),
        title: String(data.title ?? ""),
        subtitle: String(data.subtitle ?? "") || null,
        category: String(data.category ?? ""),
        categoryLabel: String(data.categoryLabel ?? "") || null,
        heroImage: String(data.heroImage ?? "") || null,
        abv: String(data.abv ?? "") || null,
        time: String(data.time ?? "") || null,
        difficulty: String(data.difficulty ?? "") || null,
        rating: String(data.rating ?? "") || null,
        reviews: Number(data.reviews ?? 0) || null,
        year: String(data.year ?? "") || null,
        origin: String(data.origin ?? "") || null,
        historyTitle: String(data.historyTitle ?? "") || null,
        historyText: String(data.historyText ?? "") || null,
        tastingColor: String(data.tastingColor ?? "") || null,
        tastingDescription: String(data.tastingDescription ?? "") || null,
        tastingTemp: String(data.tastingTemp ?? "") || null,
        tastingGlass: String(data.tastingGlass ?? "") || null,
        tastingPairing: Array.isArray(data.tastingPairing) ? data.tastingPairing : null,
        sweet: Number(data.sweet ?? 0) || null,
        sour: Number(data.sour ?? 0) || null,
        bitter: Number(data.bitter ?? 0) || null,
        spicy: Number(data.spicy ?? 0) || null,
        fruity: Number(data.fruity ?? 0) || null,
        herbal: Number(data.herbal ?? 0) || null,
        tips: Array.isArray(data.tips) ? data.tips : null,
        authorName: String(data.authorName ?? "") || null,
        authorDate: String(data.authorDate ?? "") || null,
        featured: data.featured ? 1 : 0,
      });
      setLocalRecipes(getLocalRecipes());
      setRecipeOpen(false);
      resetRecipe();
      setSaveNotice(`Рецепт «${data.title}» сохранён локально (API недоступен). На VPS с запущенным бэкендом он попадёт в базу автоматически.`);
    },
  });

  /* Массовая ИИ-разметка этапов трекера для уже существующих рецептов без плана */
  const { data: recipesWithoutTrackerStages } = trpc.recipe.listWithoutTrackerStages.useQuery(undefined, {
    enabled: tab === "recipes",
  });
  // skipGlobalInvalidate: разметка идёт в цикле по всем рецептам — без этого после
  // каждого рецепта админка перезапрашивала бы все данные на экране (см. providers/trpc.tsx).
  // Обновление делается один раз в конце runBulkTrackerStagesAI.
  const generateOneTrackerStages = trpc.recipe.generateTrackerStagesAI.useMutation({
    meta: { skipGlobalInvalidate: true },
  });
  const [bulkTrackerProgress, setBulkTrackerProgress] = useState<{ done: number; total: number; failed: string[] } | null>(null);

  async function runBulkTrackerStagesAI() {
    const list = recipesWithoutTrackerStages ?? [];
    if (list.length === 0) return;
    setBulkTrackerProgress({ done: 0, total: list.length, failed: [] });
    const failed: string[] = [];
    for (let i = 0; i < list.length; i++) {
      try {
        await generateOneTrackerStages.mutateAsync({ recipeId: list[i].id });
      } catch {
        failed.push(list[i].title);
      }
      setBulkTrackerProgress({ done: i + 1, total: list.length, failed: [...failed] });
    }
    utils.recipe.listWithoutTrackerStages.invalidate();
    utils.recipe.list.invalidate();
  }

  const upsertPlace = trpc.place.upsert.useMutation({
    onSuccess: () => { utils.place.list.invalidate(); setPlaceOpen(false); resetPlace(); },
  });

  /* Recipe form state */
  const [recipeOpen, setRecipeOpen] = useState(false);
  const [editRecipeId, setEditRecipeId] = useState<number | undefined>();
  const [rForm, setRForm] = useState({ ...EMPTY_RECIPE });
  const [pairingStr, setPairingStr] = useState("");
  const [tipsStr, setTipsStr] = useState("");
  const [recipeSearch, setRecipeSearch] = useState("");
  const [recipeSort, setRecipeSort] = useState<{ key: string; dir: "asc" | "desc" }>({ key: "id", dir: "desc" });

  function resetRecipe() {
    setRForm({ ...EMPTY_RECIPE });
    setPairingStr(""); setTipsStr(""); setEditRecipeId(undefined);
  }
  async function startEditRecipe(r: NonNullable<typeof recipes>[0]) {
    setEditRecipeId(r.id);
    // Загружаем полный рецепт с ингредиентами и шагами
    const full = await utils.recipe.bySlugAdmin.fetch({ slug: r.slug });
    const ings: IngredientInput[] = (full?.ingredients ?? []).map((i: any) => ({
      name: i.name ?? "", amount: i.amount ?? "", note: i.note ?? "",
    }));
    const stps: StepInput[] = (full?.steps ?? []).map((s: any) => ({
      stepNum: s.stepNum ?? 1, title: s.title ?? "", text: s.text ?? "",
    }));
    const trackerStgs: TrackerStageInput[] = (full?.trackerStages ?? []).map((s: any) => ({
      stageType: s.stageType, title: s.title, dayOffset: s.dayOffset, repeatEveryDays: s.repeatEveryDays ?? undefined,
    }));
    setRForm({
      ...EMPTY_RECIPE,
      slug: r.slug, title: r.title, subtitle: r.subtitle ?? "",
      category: r.category, categoryLabel: r.categoryLabel ?? "",
      heroImage: r.heroImage ?? "", abv: r.abv ?? "", time: r.time ?? "",
      difficulty: r.difficulty ?? "", rating: String(r.rating ?? ""),
      reviews: r.reviews ?? 0, year: r.year ?? "", origin: r.origin ?? "",
      historyTitle: r.historyTitle ?? "", historyText: r.historyText ?? "",
      tastingColor: r.tastingColor ?? "", tastingDescription: r.tastingDescription ?? "",
      tastingTemp: r.tastingTemp ?? "", tastingGlass: r.tastingGlass ?? "",
      tastingPairing: r.tastingPairing ?? [],
      sweet: r.sweet ?? 0, sour: r.sour ?? 0, bitter: r.bitter ?? 0,
      spicy: r.spicy ?? 0, fruity: r.fruity ?? 0, herbal: r.herbal ?? 0,
      tips: r.tips ?? [],
      authorName: r.authorName ?? "", authorDate: r.authorDate ?? "", featured: !!r.featured,
      ingredients: ings, steps: stps, trackerStages: trackerStgs,
    });
    setPairingStr(arrStr(r.tastingPairing));
    setTipsStr(arrStr(r.tips));
    setRecipeOpen(true);
  }
  function submitRecipe() {
    const data = {
      ...rForm,
      id: editRecipeId,
      rating: rForm.rating || undefined,
      tastingPairing: jsonArr(pairingStr),
      tips: jsonArr(tipsStr),
      ingredients: rForm.ingredients.length > 0 ? rForm.ingredients : undefined,
      steps: rForm.steps.length > 0 ? rForm.steps : undefined,
      trackerStages: rForm.trackerStages.length > 0 ? rForm.trackerStages : undefined,
    };
    upsertRecipe.mutate(data);
  }

  /* Place form state */
  const [placeOpen, setPlaceOpen] = useState(false);
  const [editPlaceId, setEditPlaceId] = useState<number | undefined>();
  const [pForm, setPForm] = useState({ ...EMPTY_PLACE });
  const [tagsStr, setTagsStr] = useState("");
  const [prosStr, setProsStr] = useState("");
  const [consStr, setConsStr] = useState("");

  function resetPlace() {
    setPForm({ ...EMPTY_PLACE });
    setTagsStr(""); setProsStr(""); setConsStr(""); setEditPlaceId(undefined);
  }
  function startEditPlace(p: NonNullable<typeof places>[0]) {
    setEditPlaceId(p.id);
    setPForm({
      ...EMPTY_PLACE,
      slug: p.slug, name: p.name, city: p.city ?? "", address: p.address ?? "",
      metro: p.metro ?? "", phone: p.phone ?? "", website: p.website ?? "", yandexUrl: p.yandexUrl ?? "",
      lat: p.lat !== null && p.lat !== undefined ? String(p.lat) : "",
      lng: p.lng !== null && p.lng !== undefined ? String(p.lng) : "",
      rating: String(p.rating ?? ""), reviews: p.reviews ?? 0,
      price: p.price ?? "", hours: p.hours ?? "", image: p.image ?? "",
      menuFiles: p.menuFiles ?? [],
      tags: p.tags ?? [], description: p.description ?? "",
      infusionsHighlight: p.infusionsHighlight ?? "", infusionsSignature: p.infusionsSignature ?? "",
      externalSource: p.externalSource ?? "", externalSummary: p.externalSummary ?? "",
      externalPros: p.externalPros ?? [], externalCons: p.externalCons ?? [],
    });
    setTagsStr(arrStr(p.tags));
    setProsStr(arrStr(p.externalPros));
    setConsStr(arrStr(p.externalCons));
    setPlaceOpen(true);
  }
  function submitPlace() {
    const latNum = pForm.lat.trim() === "" ? undefined : Number(pForm.lat.replace(",", "."));
    const lngNum = pForm.lng.trim() === "" ? undefined : Number(pForm.lng.replace(",", "."));
    if (pForm.lat.trim() !== "" && Number.isNaN(latNum)) {
      alert("Широта указана некорректно — введите число, например 55.751244");
      return;
    }
    if (pForm.lng.trim() !== "" && Number.isNaN(lngNum)) {
      alert("Долгота указана некорректно — введите число, например 37.618423");
      return;
    }
    const { lat, lng, ...rest } = pForm;
    const data = {
      ...rest,
      id: editPlaceId,
      lat: latNum,
      lng: lngNum,
      rating: pForm.rating || undefined,
      tags: jsonArr(tagsStr),
      externalPros: jsonArr(prosStr),
      externalCons: jsonArr(consStr),
    };
    upsertPlace.mutate(data);
  }

  /* ═══════════════════════════════════════
     Render
     ═══════════════════════════════════════ */
  return (
    <main className="min-h-screen px-4 py-8 md:px-8" style={{ background: "var(--card-bg)", color: "var(--text-primary)" }}>
      <div className="mx-auto max-w-6xl">
        <h1 className="text-3xl font-bold mb-8" style={{ fontFamily: "var(--font-heading)", color: "var(--accent)" }}>
          Админ-панель
        </h1>

        {aiHealth && (
          aiHealth.lastRequestUsedFallback ? (
            <div
              className="mb-6 rounded-xl px-5 py-4 flex items-center gap-3"
              style={{ background: "#fef3c7", border: "1px solid #fcd34d", color: "#92400e" }}
            >
              <AlertTriangle size={22} className="shrink-0" />
              <div className="text-sm" style={{ fontFamily: "var(--font-body)", lineHeight: 1.5 }}>
                <div className="font-semibold">Основная ИИ-модель недоступна — сейчас работает резервная ({aiHealth.lastRequestModel ?? "неизвестно"})</div>
                <div>
                  За последний час: {aiHealth.fallbackRequestsLastHour} из {aiHealth.requestsLastHour} запросов ушли на резервную модель.
                  {aiHealth.lastRequestAt && ` Последний запрос: ${new Date(aiHealth.lastRequestAt).toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}.`}
                </div>
              </div>
            </div>
          ) : aiHealth.lastRequestModel ? (
            <div
              className="mb-6 rounded-xl px-5 py-3 flex items-center gap-3 text-sm"
              style={{ background: "#dcfce7", border: "1px solid #86efac", color: "#166534", fontFamily: "var(--font-body)" }}
            >
              <div className="w-2 h-2 rounded-full shrink-0" style={{ background: "#16a34a" }} />
              <span>
                ИИ работает штатно, основная модель: <strong>{aiHealth.lastRequestModel}</strong>.
                {aiHealth.lastRequestAt && ` Последний запрос: ${new Date(aiHealth.lastRequestAt).toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}.`}
                {" "}Запросов за час: {aiHealth.requestsLastHour}.
              </span>
            </div>
          ) : (
            <div
              className="mb-6 rounded-xl px-5 py-3 text-sm"
              style={{ background: "var(--bg-card)", border: "1px solid var(--border)", color: "var(--text-muted)", fontFamily: "var(--font-body)" }}
            >
              ИИ-запросов пока не было — статус модели появится после первого обращения к ИИ на сайте.
            </div>
          )
        )}

        {imageHealth && (
          imageHealth.lastAttemptFailed ? (
            <div
              className="mb-6 rounded-xl px-5 py-4 flex items-center gap-3"
              style={{ background: "#fee2e2", border: "1px solid #fca5a5", color: "#991b1b" }}
            >
              <AlertTriangle size={22} className="shrink-0" />
              <div className="text-sm" style={{ fontFamily: "var(--font-body)", lineHeight: 1.5 }}>
                <div className="font-semibold">Генерация этикеток сейчас падает с ошибкой (последняя попытка неудачна)</div>
                <div>
                  За последний час: {imageHealth.failedAttemptsLastHour} из {imageHealth.attemptsLastHour} попыток завершились ошибкой.
                  {imageHealth.lastAttemptAt && ` Последняя попытка: ${new Date(imageHealth.lastAttemptAt).toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}.`}
                  {" "}У изображений нет резервной модели — деньги за неудачные попытки автоматически возвращаются пользователю.
                </div>
              </div>
            </div>
          ) : imageHealth.lastAttemptAt ? (
            <div
              className="mb-6 rounded-xl px-5 py-3 flex items-center gap-3 text-sm"
              style={{ background: "#dcfce7", border: "1px solid #86efac", color: "#166534", fontFamily: "var(--font-body)" }}
            >
              <div className="w-2 h-2 rounded-full shrink-0" style={{ background: "#16a34a" }} />
              <span>
                Генерация этикеток работает штатно.
                {` Последняя попытка: ${new Date(imageHealth.lastAttemptAt).toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}.`}
                {" "}Попыток за час: {imageHealth.attemptsLastHour}.
              </span>
            </div>
          ) : (
            <div
              className="mb-6 rounded-xl px-5 py-3 text-sm"
              style={{ background: "var(--bg-card)", border: "1px solid var(--border)", color: "var(--text-muted)", fontFamily: "var(--font-body)" }}
            >
              Генераций этикеток пока не было — статус появится после первого обращения.
            </div>
          )
        )}

        {/* ── Счётчик посещений (собственный, серверный) ── */}
        {visitStats && (
          <div className="mb-6 rounded-xl p-5" style={{ background: "var(--bg-card)", border: "1px solid var(--border)" }}>
            <div className="flex items-center gap-2 mb-4">
              <BarChart3 size={18} style={{ color: "var(--accent)" }} />
              <h3 className="text-base font-bold" style={{ color: "var(--text-primary)", fontFamily: "var(--font-heading)" }}>
                Посещаемость сайта
              </h3>
              <span className="text-xs" style={{ color: "var(--text-muted)", fontFamily: "var(--font-body)" }}>
                собственный счётчик — не режется блокировщиками
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
              {[
                { label: "Сегодня", views: visitStats.todayPageviews, vis: visitStats.todayVisits },
                { label: "7 дней", views: visitStats.last7Pageviews, vis: visitStats.last7Visits },
                { label: "30 дней", views: visitStats.last30Pageviews, vis: visitStats.last30Visits },
                { label: "Всё время", views: visitStats.totalPageviews, vis: visitStats.totalVisits },
              ].map((c) => (
                <div key={c.label} className="rounded-lg p-3" style={{ background: "var(--surface)" }}>
                  <div className="text-xs mb-1" style={{ color: "var(--text-muted)", fontFamily: "var(--font-body)" }}>{c.label}</div>
                  <div className="text-2xl font-bold" style={{ color: "var(--text-primary)", fontFamily: "var(--font-heading)" }}>{c.vis}</div>
                  <div className="text-xs mt-0.5" style={{ color: "var(--text-secondary)", fontFamily: "var(--font-body)" }}>
                    посетителей
                  </div>
                  <div className="text-xs mt-1" style={{ color: "var(--text-muted)", fontFamily: "var(--font-body)" }}>
                    {c.views} просмотров
                  </div>
                </div>
              ))}
            </div>
            {/* Мини-график по дням за 30 дней (простые столбики, без внешних либ).
                При малом числе дней (сайт только начал считать) один-два столбика
                растягивались на всю ширину и превращались в сплошную полосу без
                видимых цифр — непонятно, что это вообще такое. Ниже 3 дней данных
                показываем просто список по дням текстом, это честнее графика.
                Дата подписана под КАЖДЫМ столбиком (раньше — только у первого и
                последнего, остальные приходилось искать по всплывающей подсказке
                при наведении, что на телефоне вообще не работает). */}
            {visitStats.daily.length > 0 && (
              visitStats.daily.length < 3 ? (
                <div className="rounded-lg p-3" style={{ background: "var(--surface)" }}>
                  <p className="text-xs mb-2" style={{ color: "var(--text-muted)", fontFamily: "var(--font-body)" }}>
                    Данных пока мало — график по дням появится через несколько дней. Пока по дням:
                  </p>
                  <div className="space-y-1">
                    {visitStats.daily.map((d) => (
                      <div key={d.day} className="flex items-center justify-between text-sm" style={{ fontFamily: "var(--font-body)" }}>
                        <span style={{ color: "var(--text-secondary)" }}>{d.day}</span>
                        <span style={{ color: "var(--text-primary)" }}>{d.visits} посетителей · {d.pageviews} просмотров</span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div>
                  <p className="text-xs mb-1.5 text-center" style={{ color: "var(--text-muted)", fontFamily: "var(--font-body)" }}>
                    уникальные посетители по дням
                  </p>
                  <div className="flex items-end justify-center gap-1 h-24" style={{ borderBottom: "1px solid var(--border)" }}>
                    {(() => {
                      const maxV = Math.max(1, ...visitStats.daily.map((d) => d.visits));
                      const showLabels = visitStats.daily.length <= 10;
                      return visitStats.daily.map((d) => (
                        <div key={d.day} className="flex flex-col items-center justify-end h-full" style={{ flex: showLabels ? "0 1 48px" : "1 1 0", maxWidth: showLabels ? 48 : undefined }}>
                          {showLabels && (
                            <span className="text-xs mb-1" style={{ color: "var(--text-secondary)", fontFamily: "var(--font-body)" }}>
                              {d.visits}
                            </span>
                          )}
                          <div
                            className="w-full rounded-t transition-all"
                            style={{ height: `${Math.max(2, (d.visits / maxV) * 100)}%`, background: "var(--accent)", minWidth: 3 }}
                            title={`${d.day}: ${d.visits} посетителей, ${d.pageviews} просмотров`}
                          />
                        </div>
                      ));
                    })()}
                  </div>
                  {/* Дата под каждым столбиком — короткий формат (ДД.ММ), развёрнутый на 90°,
                      чтобы даже 30 дат за месяц помещались без наложения текста друг на друга. */}
                  <div className="flex justify-center gap-1 mt-1" style={{ height: 34 }}>
                    {visitStats.daily.map((d) => {
                      const [, m, day] = d.day.split("-");
                      return (
                        <div
                          key={d.day}
                          className="flex justify-center"
                          style={{ flex: visitStats.daily.length <= 10 ? "0 1 48px" : "1 1 0", maxWidth: visitStats.daily.length <= 10 ? 48 : undefined }}
                        >
                          <span
                            className="text-xs whitespace-nowrap"
                            style={{
                              color: "var(--text-muted)",
                              fontFamily: "var(--font-body)",
                              writingMode: "vertical-rl",
                              transform: "rotate(180deg)",
                            }}
                          >
                            {day}.{m}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )
            )}
          </div>
        )}

        {isAdmin && <HolidayHeroToggle />}
        {isAdmin && <NewsletterPanel />}

        <Tabs value={tab} onValueChange={setTab}>
          <TabsList className="mb-6 flex-wrap">
            <TabsTrigger value="recipes">Рецепты ({apiRecipes ? recipes.length : (tabCounts?.recipes ?? 0)})</TabsTrigger>
            <TabsTrigger value="places">Места ({apiPlaces ? places.length : (tabCounts?.places ?? 0)})</TabsTrigger>
            {isAdmin && (
              <>
                <TabsTrigger value="labelExamples">Примеры этикеток ({tabCounts?.labelExamples ?? 0})</TabsTrigger>
                <TabsTrigger value="moderation">Модерация ({tabCounts?.recipeSubmissions ?? 0})</TabsTrigger>
                <TabsTrigger value="placeSubmissions">Заявки на заведения ({tabCounts?.placeSubmissions ?? 0})</TabsTrigger>
                <TabsTrigger value="users">Пользователи ({tabCounts?.users ?? 0})</TabsTrigger>
                <TabsTrigger value="feedback">Обращения ({tabCounts?.feedback ?? 0})</TabsTrigger>
                <TabsTrigger value="comments">Комментарии ({tabCounts?.comments ?? 0})</TabsTrigger>
              </>
            )}
          </TabsList>

          {/* ─── Уведомление о локальном сохранении ─── */}
          {saveNotice && (
            <div className="mb-4 p-4 rounded-lg text-sm" style={{ background: "#fef3c7", border: "1px solid #fde68a", color: "#92400e" }}>
              {saveNotice}
              <button className="ml-2 underline" onClick={() => setSaveNotice("")}>Закрыть</button>
            </div>
          )}

          {/* ─── Рецепты ─── */}
          <TabsContent value="recipes">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between flex-wrap gap-2">
                <CardTitle>Список рецептов</CardTitle>
                <div className="flex items-center gap-2 flex-wrap">
                  {(recipesWithoutTrackerStages?.length ?? 0) > 0 && (
                    <Button size="sm" variant="outline" disabled={!!bulkTrackerProgress && bulkTrackerProgress.done < bulkTrackerProgress.total}
                      onClick={runBulkTrackerStagesAI}>
                      <Sparkles size={14} className="mr-1" />
                      {bulkTrackerProgress && bulkTrackerProgress.done < bulkTrackerProgress.total
                        ? `Размечаю... ${bulkTrackerProgress.done}/${bulkTrackerProgress.total}`
                        : `Разметить этапы трекера для ${recipesWithoutTrackerStages?.length} рецептов без плана`}
                    </Button>
                  )}
                  {bulkTrackerProgress && bulkTrackerProgress.done === bulkTrackerProgress.total && bulkTrackerProgress.failed.length > 0 && (
                    <span className="text-xs" style={{ color: "#dc2626" }}>
                      Не удалось: {bulkTrackerProgress.failed.join(", ")}
                    </span>
                  )}
                  <Dialog open={recipeOpen} onOpenChange={(o) => { if (!o) resetRecipe(); setRecipeOpen(o); }}>
                    <DialogTrigger asChild>
                      <Button size="sm" onClick={() => { resetRecipe(); setRecipeOpen(true); }}>
                        + Добавить рецепт
                      </Button>
                    </DialogTrigger>
                    <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
                      <DialogHeader>
                        <DialogTitle>{editRecipeId ? "Редактировать" : "Новый"} рецепт</DialogTitle>
                    </DialogHeader>
                    <RecipeForm
                      form={rForm} setForm={setRForm}
                      pairingStr={pairingStr} setPairingStr={setPairingStr}
                      tipsStr={tipsStr} setTipsStr={setTipsStr}
                      editRecipeId={editRecipeId}
                    />
                    <div className="flex justify-end gap-2 mt-4">
                      <Button variant="outline" onClick={() => { resetRecipe(); setRecipeOpen(false); }}>Отмена</Button>
                      <Button onClick={submitRecipe} disabled={upsertRecipe.isPending}>
                        {upsertRecipe.isPending ? "Сохраняю..." : "Сохранить"}
                      </Button>
                    </div>
                  </DialogContent>
                </Dialog>
                </div>
              </CardHeader>
              <CardContent>
                {/* Поиск */}
                <div className="mb-4 relative">
                  <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: "var(--text-muted)" }} />
                  <Input
                    value={recipeSearch}
                    onChange={(e) => setRecipeSearch(e.target.value)}
                    placeholder="Поиск по названию, slug, категории..."
                    className="pl-9"
                  />
                </div>
                {rLoading ? (
                  <p>Загрузка...</p>
                ) : !displayRecipes?.length ? (
                  <p className="text-muted-foreground">Нет рецептов</p>
                ) : (() => {
                  // Фильтрация
                  const q = recipeSearch.toLowerCase();
                  const filtered = displayRecipes.filter((r) =>
                    !q || r.title.toLowerCase().includes(q) || r.slug.toLowerCase().includes(q) || (r.categoryLabel || r.category || "").toLowerCase().includes(q)
                  );
                  // Сортировка
                  const sorted = [...filtered].sort((a, b) => {
                    const { key, dir } = recipeSort;
                    const av = (a as any)[key] ?? "";
                    const bv = (b as any)[key] ?? "";
                    const cmp = typeof av === "number" && typeof bv === "number" ? av - bv : String(av).localeCompare(String(bv));
                    return dir === "asc" ? cmp : -cmp;
                  });
                  const toggleSort = (key: string) => {
                    setRecipeSort((prev) => prev.key === key ? { key, dir: prev.dir === "asc" ? "desc" : "asc" } : { key, dir: "asc" });
                  };
                  const SortHead = ({ k, label }: { k: string; label: string }) => (
                    <TableHead
                      className="cursor-pointer select-none"
                      onClick={() => toggleSort(k)}
                    >
                      <span className="inline-flex items-center gap-1">
                        {label}
                        <ArrowUpDown size={12} style={{ opacity: recipeSort.key === k ? 1 : 0.3 }} />
                      </span>
                    </TableHead>
                  );
                  return (
                    <>
                      <p className="text-xs mb-2" style={{ color: "var(--text-muted)" }}>Показано: {sorted.length} из {displayRecipes.length}</p>
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <SortHead k="id" label="ID" />
                            <SortHead k="title" label="Название" />
                            <SortHead k="slug" label="Slug" />
                            <SortHead k="category" label="Категория" />
                            <TableHead className="text-right">Действия</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {sorted.map((r) => {
                            const isLocal = r.id < 0;
                            return (
                              <TableRow key={r.id} style={isLocal ? { background: "rgba(254, 243, 199, 0.3)" } : undefined}>
                                <TableCell>
                                  {r.id}
                                  {isLocal && <span className="ml-1 text-xs px-1.5 py-0.5 rounded" style={{ background: "#fde68a", color: "#92400e" }}>local</span>}
                                </TableCell>
                                <TableCell className="font-medium">{r.title}</TableCell>
                                <TableCell className="text-muted-foreground">{r.slug}</TableCell>
                                <TableCell>{r.categoryLabel || r.category}</TableCell>
                                <TableCell className="text-right space-x-2">
                                  <Button size="sm" variant="outline" onClick={() => startEditRecipe(r)}>
                                    Изменить
                                  </Button>
                                  <Button size="sm"
                                    style={{ background: "#dc2626", color: "#fff", border: "none" }}
                                    onClick={() => {
                                      if (!confirm("Удалить рецепт?")) return;
                                      if (isLocal) {
                                        deleteLocalRecipe(r.id);
                                        setLocalRecipes(getLocalRecipes());
                                      } else {
                                        deleteRecipe.mutate({ id: r.id });
                                      }
                                    }}>
                                    <Trash2 size={14} className="mr-1" />
                                    Удалить
                                  </Button>
                                </TableCell>
                              </TableRow>
                            );
                          })}
                        </TableBody>
                      </Table>
                    </>
                  );
                })()}
              </CardContent>
            </Card>
          </TabsContent>

          {/* ─── Примеры этикеток (витрина на странице генератора) ─── */}
          <TabsContent value="labelExamples">
            <div className="space-y-8">
              <LabelBeforeAfterAdmin />
              <LabelExamplesAdmin />
            </div>
          </TabsContent>

          {/* ─── Места ─── */}
          <TabsContent value="places">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle>Список мест</CardTitle>
                <div className="flex items-center gap-2">
                  <Button size="sm" variant="outline" onClick={() => checkWebsitesNow.mutate()} disabled={checkWebsitesNow.isPending}>
                    {checkWebsitesNow.isPending ? "Проверяю сайты..." : "Проверить сайты сейчас"}
                  </Button>
                  <Dialog open={placeOpen} onOpenChange={(o) => { if (!o) resetPlace(); setPlaceOpen(o); }}>
                  <DialogTrigger asChild>
                    <Button size="sm" onClick={() => { resetPlace(); setPlaceOpen(true); }}>
                      + Добавить место
                    </Button>
                  </DialogTrigger>
                  <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
                    <DialogHeader>
                      <DialogTitle>{editPlaceId ? "Редактировать" : "Новое"} место</DialogTitle>
                    </DialogHeader>
                    <PlaceForm
                      form={pForm} setForm={setPForm}
                      tagsStr={tagsStr} setTagsStr={setTagsStr}
                      prosStr={prosStr} setProsStr={setProsStr}
                      consStr={consStr} setConsStr={setConsStr}
                    />
                    <div className="flex justify-end gap-2 mt-4">
                      <Button variant="outline" onClick={() => { resetPlace(); setPlaceOpen(false); }}>Отмена</Button>
                      <Button onClick={submitPlace} disabled={upsertPlace.isPending}>
                        {upsertPlace.isPending ? "Сохраняю..." : "Сохранить"}
                      </Button>
                    </div>
                  </DialogContent>
                </Dialog>
                </div>
              </CardHeader>
              <CardContent>
                {pLoading ? (
                  <p>Загрузка...</p>
                ) : !places?.length ? (
                  <p className="text-muted-foreground">Нет мест</p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>ID</TableHead>
                        <TableHead>Название</TableHead>
                        <TableHead>Город</TableHead>
                        <TableHead>Адрес</TableHead>
                        <TableHead>Сайт</TableHead>
                        <TableHead className="text-right">Действия</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {places.map((p) => (
                        <TableRow key={p.id}>
                          <TableCell>{p.id}</TableCell>
                          <TableCell className="font-medium">{p.name}</TableCell>
                          <TableCell>{p.city}</TableCell>
                          <TableCell className="max-w-[220px] truncate" title={p.address ?? ""}>
                            {p.address || <span className="text-xs" style={{ color: "var(--text-muted)" }}>—</span>}
                          </TableCell>
                          <TableCell>
                            {!p.website ? (
                              <span className="text-xs" style={{ color: "var(--text-muted)" }}>—</span>
                            ) : (
                              <span
                                className="text-xs px-2 py-0.5 rounded-full"
                                style={
                                  p.websiteStatus === "ok"
                                    ? { background: "#d8f3dc", color: "#386641" }
                                    : p.websiteStatus === "unreachable"
                                    ? { background: "#fee2e2", color: "#991b1b" }
                                    : { background: "#f3f4f6", color: "#6b7280" }
                                }
                                title={p.websiteLastCheckedAt ? `Проверено: ${new Date(p.websiteLastCheckedAt).toLocaleDateString("ru-RU")}` : "Ещё не проверялось"}
                              >
                                {p.websiteStatus === "ok" ? "Доступен" : p.websiteStatus === "unreachable" ? "Недоступен" : "Не проверялся"}
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="text-right space-x-2">
                            <Button size="sm" variant="outline" onClick={() => startEditPlace(p)}>
                              Изменить
                            </Button>
                            <Button size="sm" variant="destructive"
                              onClick={() => { if (confirm("Удалить место?")) deletePlace.mutate({ id: p.id }); }}>
                              Удалить
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          {/* ─── Модерация заявок ─── */}
          <TabsContent value="moderation">
            <ModerationTab />
          </TabsContent>
          <TabsContent value="placeSubmissions">
            <PlaceModerationTab />
          </TabsContent>
          <TabsContent value="users">
            <UsersTab />
          </TabsContent>
          <TabsContent value="feedback">
            <FeedbackTab />
          </TabsContent>
          <TabsContent value="comments">
            <CommentsModerationTab />
          </TabsContent>
        </Tabs>
      </div>
    </main>
  );
}

/* ═══════════════════════════════════════
   RecipeForm
   ═══════════════════════════════════════ */
function RecipeForm({
  form, setForm,
  pairingStr, setPairingStr,
  tipsStr, setTipsStr,
  editRecipeId,
}: {
  form: typeof EMPTY_RECIPE; setForm: React.Dispatch<React.SetStateAction<typeof EMPTY_RECIPE>>;
  pairingStr: string; setPairingStr: (v: string) => void;
  tipsStr: string; setTipsStr: (v: string) => void;
  editRecipeId?: number;
}) {
  const f = form;
  const update = (patch: Partial<typeof f>) => setForm((prev) => ({ ...prev, ...patch }));
  const utils = trpc.useUtils();
  const aiTrackerStages = trpc.recipe.generateTrackerStagesAI.useMutation({
    onSuccess: (data) => {
      update({ trackerStages: data.stages.map((s) => ({ stageType: s.stageType, title: s.title, dayOffset: s.dayOffset, repeatEveryDays: s.repeatEveryDays })) });
      utils.recipe.list.invalidate();
    },
    onError: (err) => alert("Ошибка ИИ-разметки: " + err.message),
  });
  const num = (v: string) => (v === "" ? 0 : Number(v));
  const heroFileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const genImageMutation = trpc.recipe.generateImage.useMutation({
    onSuccess: (r) => update({ heroImage: r.path }),
    onError: (err) => alert("Не удалось сгенерировать картинку: " + err.message),
  });

  const handleHeroUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const allowedTypes = ["image/jpeg", "image/jpg", "image/png", "image/webp"];
    if (!allowedTypes.includes(file.type)) { alert("Допустимые форматы: JPG, PNG, WebP"); return; }
    if (file.size > 5 * 1024 * 1024) { alert("Максимальный размер — 5 МБ"); return; }
    // Проверка ориентации
    const img = new Image();
    const url = URL.createObjectURL(file);
    const isLandscape = await new Promise<boolean>((resolve) => {
      img.onload = () => { URL.revokeObjectURL(url); resolve(img.width >= img.height); };
      img.src = url;
    });
    if (!isLandscape) { alert("Используйте картинку в альбомной (горизонтальной) ориентации"); return; }
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const token = localStorage.getItem("auth-token") || "";
      const res = await fetch("/api/upload-image", { method: "POST", headers: token ? { Authorization: `Bearer ${token}` } : undefined, body: fd });
      const data = await res.json();
      if (data.success && data.path) {
        update({ heroImage: data.path });
      } else {
        alert("Ошибка загрузки: " + (data.error || "неизвестная ошибка"));
      }
    } catch { alert("Ошибка загрузки файла"); }
    finally { setUploading(false); if (heroFileRef.current) heroFileRef.current.value = ""; }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4">
        <Field label="Slug (URL)*" value={f.slug} onChange={(v) => update({ slug: v })} />
        <Field label="Название*" value={f.title} onChange={(v) => update({ title: v })} />
      </div>
      <Field label="Подзаголовок" value={f.subtitle} onChange={(v) => update({ subtitle: v })} />
      <div className="grid grid-cols-3 gap-4">
        <div>
          <Label className="text-xs">Категория*</Label>
          <select className="w-full h-10 rounded-md border px-3 text-sm mt-1" style={{ background: "var(--bg-card)", borderColor: "var(--border)", color: "var(--text-primary)" }} value={f.category} onChange={(e) => update({ category: e.target.value, categoryLabel: CATEGORY_LABELS[e.target.value] || "" })}>
            {CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </div>
        <Field label="Метка категории" value={f.categoryLabel} onChange={(v) => update({ categoryLabel: v })} />
        <div>
          <Label className="text-xs">Изображение (hero)</Label>
          <div className="flex gap-1 mt-1">
            <Input value={f.heroImage} onChange={(e) => update({ heroImage: e.target.value })} placeholder="/uploads/recipes/..." className="flex-1" />
            <input ref={heroFileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handleHeroUpload} />
            <Button type="button" size="sm" variant="outline" disabled={uploading} onClick={() => heroFileRef.current?.click()} className="shrink-0 h-10">
              {uploading ? "..." : <Upload size={14} />}
            </Button>
            <Button
              type="button" size="sm" variant="outline" className="shrink-0 h-10"
              title="Сгенерировать картинку ИИ по названию, категории и ингредиентам"
              disabled={genImageMutation.isPending || f.title.trim().length < 2}
              onClick={() => genImageMutation.mutate({
                title: f.title, category: f.category, categoryLabel: f.categoryLabel, subtitle: f.subtitle,
                ingredients: f.ingredients.map((i) => i.name.trim()).filter(Boolean),
              })}
            >
              {genImageMutation.isPending ? "Рисую…" : "✨ ИИ"}
            </Button>
          </div>
          {genImageMutation.isPending && <p className="text-xs mt-1" style={{ color: "var(--text-muted)" }}>Генерация занимает до минуты…</p>}
          {f.heroImage && (
            <img loading="lazy" src={f.heroImage} alt="Превью" className="mt-2 h-20 rounded object-cover" />
          )}
        </div>
      </div>
      <div className="grid grid-cols-4 gap-4">
        <Field label="Крепость (ABV)" value={f.abv} onChange={(v) => update({ abv: v })} />
        <Field label="Время" value={f.time} onChange={(v) => update({ time: v })} />
        <div>
          <Label className="text-xs">Сложность</Label>
          <select className="w-full h-10 rounded-md border px-3 text-sm mt-1" style={{ background: "var(--bg-card)", borderColor: "var(--border)", color: "var(--text-primary)" }} value={f.difficulty} onChange={(e) => update({ difficulty: e.target.value })}>
            <option value="">—</option>
            {DIFFICULTIES.map((d) => <option key={d} value={d}>{d}</option>)}
          </select>
        </div>
        <Field label="Год / Период" value={f.year} onChange={(v) => update({ year: v })} />
      </div>
      <div className="grid grid-cols-3 gap-4">
        <Field label="Рейтинг" value={f.rating} onChange={(v) => update({ rating: v })} />
        <Field label="Отзывы (число)" value={String(f.reviews)} onChange={(v) => update({ reviews: num(v) })} />
        <Field label="Происхождение" value={f.origin} onChange={(v) => update({ origin: v })} />
      </div>

      <h3 className="font-semibold mt-4" style={{ color: "var(--accent)" }}>История</h3>
      <Field label="Заголовок истории" value={f.historyTitle} onChange={(v) => update({ historyTitle: v })} />
      <Area label="Текст истории" value={f.historyText} onChange={(v) => update({ historyText: v })} />

      <h3 className="font-semibold mt-4" style={{ color: "var(--accent)" }}>Дегустация</h3>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Цвет" value={f.tastingColor} onChange={(v) => update({ tastingColor: v })} />
        <Field label="Температура подачи" value={f.tastingTemp} onChange={(v) => update({ tastingTemp: v })} />
      </div>
      <Field label="Бокал" value={f.tastingGlass} onChange={(v) => update({ tastingGlass: v })} />
      <Area label="Описание вкуса" value={f.tastingDescription} onChange={(v) => update({ tastingDescription: v })} />
      <Area label="Сочетания (по строкам)" value={pairingStr} onChange={setPairingStr} placeholder="Сыр\nШоколад\nМясо" />

      <h3 className="font-semibold mt-4" style={{ color: "var(--accent)" }}>Вкусовой профиль (0-100)</h3>
      <div className="grid grid-cols-3 gap-4">
        {(
          [
            ["sweet", "Сладость"],
            ["sour", "Кислотность"],
            ["bitter", "Горечь"],
            ["spicy", "Острота"],
            ["fruity", "Фруктовость"],
            ["herbal", "Травянистость"],
          ] as const
        ).map(([key, label]) => (
          <div key={key}>
            <Label>{label}</Label>
            <Input
              type="number" min={0} max={100}
              value={f[key]}
              onChange={(e) => update({ [key]: num(e.target.value) })}
            />
          </div>
        ))}
      </div>

      <Area label="Советы (по строкам)" value={tipsStr} onChange={setTipsStr} placeholder="Совет 1\nСовет 2" />

      <h3 className="font-semibold mt-4" style={{ color: "var(--accent)" }}>Автор</h3>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Имя автора" value={f.authorName} onChange={(v) => update({ authorName: v })} />
        <Field label="Дата" value={f.authorDate} onChange={(v) => update({ authorDate: v })} />
      </div>

      <label className="flex items-center gap-2 text-sm cursor-pointer mt-2" style={{ color: "var(--text-secondary)" }}>
        <input type="checkbox" checked={f.featured} onChange={(e) => update({ featured: e.target.checked })} />
        Показывать в «Популярные рецепты» на главной странице
      </label>

      {/* Ингредиенты */}
      <div className="flex items-center justify-between mt-4">
        <h3 className="font-semibold" style={{ color: "var(--accent)" }}>Ингредиенты ({f.ingredients.length})</h3>
        <Button type="button" size="sm" variant="outline" onClick={() => update({ ingredients: [...f.ingredients, { name: "", amount: "", note: "" }] })}>
          <Plus size={14} className="mr-1" /> Добавить
        </Button>
      </div>
      {f.ingredients.length === 0 && <p className="text-sm" style={{ color: "var(--text-muted)" }}>Нет ингредиентов</p>}
      {f.ingredients.map((ing, i) => (
        <div key={i} className="grid grid-cols-12 gap-2 items-end">
          <div className="col-span-5">
            <Label className="text-xs">Название</Label>
            <Input value={ing.name} onChange={(e) => {
              const arr = [...f.ingredients]; arr[i] = { ...arr[i], name: e.target.value }; update({ ingredients: arr });
            }} />
          </div>
          <div className="col-span-3">
            <Label className="text-xs">Количество</Label>
            <Input value={ing.amount ?? ""} onChange={(e) => {
              const arr = [...f.ingredients]; arr[i] = { ...arr[i], amount: e.target.value }; update({ ingredients: arr });
            }} />
          </div>
          <div className="col-span-3">
            <Label className="text-xs">Примечание</Label>
            <Input value={ing.note ?? ""} onChange={(e) => {
              const arr = [...f.ingredients]; arr[i] = { ...arr[i], note: e.target.value }; update({ ingredients: arr });
            }} />
          </div>
          <div className="col-span-1">
            <Button type="button" size="sm" variant="ghost" onClick={() => update({ ingredients: f.ingredients.filter((_, j) => j !== i) })}>
              <Trash2 size={14} />
            </Button>
          </div>
        </div>
      ))}

      {/* Шаги */}
      <div className="flex items-center justify-between mt-4">
        <h3 className="font-semibold" style={{ color: "var(--accent)" }}>Шаги ({f.steps.length})</h3>
        <Button type="button" size="sm" variant="outline" onClick={() => {
          const next = f.steps.length > 0 ? Math.max(...f.steps.map((s) => s.stepNum)) + 1 : 1;
          update({ steps: [...f.steps, { stepNum: next, title: "", text: "" }] });
        }}>
          <Plus size={14} className="mr-1" /> Добавить
        </Button>
      </div>
      {f.steps.length === 0 && <p className="text-sm" style={{ color: "var(--text-muted)" }}>Нет шагов</p>}
      {f.steps.map((s, i) => (
        <div key={i} className="grid grid-cols-12 gap-2 items-start pb-2" style={{ borderBottom: "1px solid var(--border)" }}>
          <div className="col-span-1">
            <Label className="text-xs">№</Label>
            <Input type="number" value={s.stepNum} onChange={(e) => {
              const arr = [...f.steps]; arr[i] = { ...arr[i], stepNum: Number(e.target.value) }; update({ steps: arr });
            }} />
          </div>
          <div className="col-span-3">
            <Label className="text-xs">Заголовок</Label>
            <Input value={s.title ?? ""} onChange={(e) => {
              const arr = [...f.steps]; arr[i] = { ...arr[i], title: e.target.value }; update({ steps: arr });
            }} />
          </div>
          <div className="col-span-7">
            <Label className="text-xs">Описание</Label>
            <Textarea value={s.text} onChange={(e) => {
              const arr = [...f.steps]; arr[i] = { ...arr[i], text: e.target.value }; update({ steps: arr });
            }} className="min-h-[60px]" />
          </div>
          <div className="col-span-1 pt-5">
            <Button type="button" size="sm" variant="ghost" onClick={() => update({ steps: f.steps.filter((_, j) => j !== i) })}>
              <Trash2 size={14} />
            </Button>
          </div>
        </div>
      ))}

      {/* Этапы Трекера созревания — отдельный внутренний блок, НЕ показывается на странице рецепта.
          Не привязан к шагам выше: один шаг рецепта может содержать несколько таких этапов или ни одного. */}
      <div className="flex items-center justify-between mt-6 pt-4" style={{ borderTop: "1px dashed var(--border)" }}>
        <div>
          <h3 className="font-semibold" style={{ color: "var(--accent)" }}>Этапы Трекера созревания ({f.trackerStages.length})</h3>
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>Не отображается на странице рецепта — используется только для автозаполнения трекера</p>
        </div>
        <div className="flex gap-2">
          {editRecipeId && (
            <Button type="button" size="sm" variant="outline" disabled={aiTrackerStages.isPending}
              onClick={() => aiTrackerStages.mutate({ recipeId: editRecipeId })}>
              <Sparkles size={14} className="mr-1" /> {aiTrackerStages.isPending ? "Разметка..." : "Разметить через ИИ"}
            </Button>
          )}
          <Button type="button" size="sm" variant="outline"
            onClick={() => update({ trackerStages: [...f.trackerStages, { stageType: "pour", title: "", dayOffset: 0 }] })}>
            <Plus size={14} className="mr-1" /> Добавить
          </Button>
        </div>
      </div>
      {!editRecipeId && (
        <p className="text-xs" style={{ color: "var(--text-muted)" }}>Разметка через ИИ доступна после первого сохранения рецепта.</p>
      )}
      {f.trackerStages.length === 0 && <p className="text-sm" style={{ color: "var(--text-muted)" }}>Этапов нет — трекер будет использовать обобщённый запасной план</p>}
      {f.trackerStages.map((s, i) => (
        <div key={i} className="grid grid-cols-12 gap-2 items-start pb-2" style={{ borderBottom: "1px solid var(--border)" }}>
          <div className="col-span-3">
            <Label className="text-xs">Тип этапа</Label>
            <select
              value={s.stageType}
              onChange={(e) => {
                const arr = [...f.trackerStages]; arr[i] = { ...arr[i], stageType: e.target.value }; update({ trackerStages: arr });
              }}
              className="w-full rounded-md border px-2 py-1.5 text-sm"
              style={{ borderColor: "var(--border)", background: "var(--bg-primary)" }}
            >
              <option value="pour">Поставить</option>
              <option value="shake">Взболтать</option>
              <option value="strain">Слить/процедить</option>
              <option value="rest">Дать отстояться</option>
              <option value="add_ingredient">Добавить ингредиент</option>
              <option value="taste">Дегустация</option>
              <option value="custom">Другое</option>
            </select>
          </div>
          <div className="col-span-5">
            <Label className="text-xs">Название</Label>
            <Input value={s.title} onChange={(e) => {
              const arr = [...f.trackerStages]; arr[i] = { ...arr[i], title: e.target.value }; update({ trackerStages: arr });
            }} placeholder="напр. Взболтать" />
          </div>
          <div className="col-span-2">
            <Label className="text-xs">День от старта</Label>
            <Input type="number" min={0} value={s.dayOffset} onChange={(e) => {
              const arr = [...f.trackerStages]; arr[i] = { ...arr[i], dayOffset: Number(e.target.value) }; update({ trackerStages: arr });
            }} />
          </div>
          <div className="col-span-1">
            <Label className="text-xs">Повтор, дн.</Label>
            <Input type="number" min={1} value={s.repeatEveryDays ?? ""} placeholder="—" onChange={(e) => {
              const arr = [...f.trackerStages]; arr[i] = { ...arr[i], repeatEveryDays: e.target.value ? Number(e.target.value) : undefined }; update({ trackerStages: arr });
            }} />
          </div>
          <div className="col-span-1 pt-5">
            <Button type="button" size="sm" variant="ghost" onClick={() => update({ trackerStages: f.trackerStages.filter((_, j) => j !== i) })}>
              <Trash2 size={14} />
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
}

/* ═══════════════════════════════════════
   PlaceForm
   ═══════════════════════════════════════ */
function PlaceForm({
  form, setForm,
  tagsStr, setTagsStr,
  prosStr, setProsStr,
  consStr, setConsStr,
}: {
  form: typeof EMPTY_PLACE; setForm: React.Dispatch<React.SetStateAction<typeof EMPTY_PLACE>>;
  tagsStr: string; setTagsStr: (v: string) => void;
  prosStr: string; setProsStr: (v: string) => void;
  consStr: string; setConsStr: (v: string) => void;
}) {
  const f = form;
  const update = (patch: Partial<typeof f>) => setForm((prev) => ({ ...prev, ...patch }));
  const num = (v: string) => (v === "" ? 0 : Number(v));
  const resolveCoords = trpc.place.resolveCoords.useMutation();
  const [coordsError, setCoordsError] = useState("");

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4">
        <Field label="Slug (URL)*" value={f.slug} onChange={(v) => update({ slug: v })} />
        <Field label="Название*" value={f.name} onChange={(v) => update({ name: v })} />
      </div>
      <div className="grid grid-cols-3 gap-4">
        <Field label="Город" value={f.city} onChange={(v) => update({ city: v })} />
        <Field label="Адрес" value={f.address} onChange={(v) => update({ address: v })} />
        <Field label="Метро" value={f.metro} onChange={(v) => update({ metro: v })} />
      </div>
      <div className="grid grid-cols-3 gap-4">
        <Field label="Телефон" value={f.phone} onChange={(v) => update({ phone: v })} />
        <Field label="Сайт" value={f.website} onChange={(v) => update({ website: v })} />
        <Field label="Часы работы" value={f.hours} onChange={(v) => update({ hours: v })} />
      </div>
      <div>
        <label className="text-sm font-medium mb-1 block">Ссылка на Яндекс.Карты (карточка организации или кнопка «Поделиться»)</label>
        <div className="flex gap-2">
          <Input value={f.yandexUrl} onChange={(e) => update({ yandexUrl: e.target.value })} placeholder="https://yandex.ru/maps/... или короткая ссылка с «Поделиться»" />
          {f.yandexUrl.trim() && (
            <Button type="button" variant="outline" size="icon" asChild title="Открыть на Яндекс.Картах">
              <a href={f.yandexUrl} target="_blank" rel="noopener noreferrer">
                <ExternalLink size={16} />
              </a>
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            disabled={!f.yandexUrl.trim() || resolveCoords.isPending}
            onClick={async () => {
              setCoordsError("");
              try {
                const { lat, lng } = await resolveCoords.mutateAsync({ url: f.yandexUrl });
                update({ lat: String(lat), lng: String(lng) });
              } catch (err) {
                setCoordsError(err instanceof Error ? err.message : "Не удалось определить координаты");
              }
            }}
          >
            {resolveCoords.isPending ? "Ищем..." : "Определить координаты"}
          </Button>
        </div>
        {coordsError && <p className="text-xs mt-1" style={{ color: "#dc2626" }}>{coordsError}</p>}
      </div>
      <div>
        <div className="grid grid-cols-2 gap-4">
          <Field
            label="Широта (lat)"
            value={f.lat}
            onChange={(v) => update({ lat: v })}
            onPaste={(e) => {
              const pasted = e.clipboardData.getData("text").trim();
              const match = pasted.match(/^(-?\d+[.,]\d+)\s*[,;]\s*(-?\d+[.,]\d+)$/);
              if (match) {
                e.preventDefault();
                update({ lat: match[1].replace(",", "."), lng: match[2].replace(",", ".") });
              }
            }}
            placeholder="55.751244"
          />
          <Field label="Долгота (lng)" value={f.lng} onChange={(v) => update({ lng: v })} placeholder="37.618423" />
        </div>
        <p className="text-xs mt-1" style={{ color: "var(--text-muted)" }}>
          Координаты лучше не вводить руками — вставьте ссылку выше и нажмите «Определить координаты», это точнее (без угадывания).
        </p>
      </div>
      <div className="grid grid-cols-3 gap-4">
        <Field label="Рейтинг" value={f.rating} onChange={(v) => update({ rating: v })} />
        <Field label="Отзывы (число)" value={String(f.reviews)} onChange={(v) => update({ reviews: num(v) })} />
        <Field label="Ценовая категория" value={f.price} onChange={(v) => update({ price: v })} />
      </div>
      <Field label="Изображение" value={f.image} onChange={(v) => update({ image: v })} placeholder="place-name.jpg" />
      <PlaceMenuFilesField menuFiles={f.menuFiles} onChange={(menuFiles) => update({ menuFiles })} />
      <Area label="Теги (по строкам)" value={tagsStr} onChange={setTagsStr} placeholder="настойки\nавторские коктейли" />
      <Area label="Описание" value={f.description} onChange={(v) => update({ description: v })} />
      <Field label="Изюминка настоек" value={f.infusionsHighlight} onChange={(v) => update({ infusionsHighlight: v })} />
      <Field label="Фирменная настойка" value={f.infusionsSignature} onChange={(v) => update({ infusionsSignature: v })} />
      <Field label="Внешний источник" value={f.externalSource} onChange={(v) => update({ externalSource: v })} />
      <Area label="Резюме из внешнего источника" value={f.externalSummary} onChange={(v) => update({ externalSummary: v })} />
      <Area label="Плюсы (по строкам)" value={prosStr} onChange={setProsStr} />
      <Area label="Минусы (по строкам)" value={consStr} onChange={setConsStr} />
    </div>
  );
}

/* ── Файлы меню заведения (PDF или фото страниц) — можно прикрепить несколько ── */
function PlaceMenuFilesField({
  menuFiles,
  onChange,
}: {
  menuFiles: { url: string; name: string }[];
  onChange: (files: { url: string; name: string }[]) => void;
}) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  async function handleFilesSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    setUploading(true);
    setError("");
    try {
      const token = localStorage.getItem("auth-token") || "";
      const uploaded: { url: string; name: string }[] = [];
      // Грузим по одному — так проще показать понятную ошибку, если
      // конкретный файл не подошёл по типу/размеру, не теряя остальные.
      for (const file of files) {
        const fd = new FormData();
        fd.append("file", file);
        const res = await fetch("/api/upload-place-menu", {
          method: "POST",
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
          body: fd,
        });
        const data = await res.json();
        if (!res.ok || !data.path) {
          throw new Error(data.error || `Не удалось загрузить «${file.name}»`);
        }
        uploaded.push({ url: data.path, name: data.originalName || file.name });
      }
      onChange([...menuFiles, ...uploaded]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ошибка загрузки файла");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  function removeFile(idx: number) {
    onChange(menuFiles.filter((_, i) => i !== idx));
  }

  return (
    <div>
      <label className="text-sm font-medium mb-1 block">Файлы меню (PDF или фото страниц)</label>
      <div className="space-y-2 mb-2">
        {menuFiles.map((f, i) => (
          <div key={i} className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
            <FileText size={16} style={{ color: "var(--accent)" }} className="shrink-0" />
            <a href={f.url} target="_blank" rel="noopener noreferrer" className="flex-1 truncate hover:underline" style={{ color: "var(--text-primary)" }}>
              {f.name}
            </a>
            <button type="button" onClick={() => removeFile(i)} className="p-1 rounded hover:opacity-60 shrink-0" style={{ color: "var(--text-muted)" }} title="Удалить">
              <Trash2 size={14} />
            </button>
          </div>
        ))}
      </div>
      <input ref={fileInputRef} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" multiple onChange={handleFilesSelected} className="hidden" id="place-menu-upload" />
      <Button type="button" variant="outline" size="sm" disabled={uploading} onClick={() => fileInputRef.current?.click()}>
        {uploading ? "Загрузка..." : <><Upload size={14} className="mr-1.5" /> Добавить файл(ы) меню</>}
      </Button>
      {error && <p className="text-xs mt-1" style={{ color: "#dc2626" }}>{error}</p>}
    </div>
  );
}

const FEEDBACK_TOPIC_LABELS: Record<string, string> = {
  general: "Общий вопрос",
  recipe: "Рецепт / Ошибка",
  bug: "Баг на сайте",
  feature: "Предложение",
  place: "Добавить заведение",
  account_deletion: "Удаление аккаунта",
  other: "Другое",
};

function FeedbackTab() {
  const utils = trpc.useUtils();
  const [filter, setFilter] = useState<string>("new");
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [answerDraft, setAnswerDraft] = useState("");

  const { data: items, isLoading } = trpc.feedback.list.useQuery();

  const reply = trpc.feedback.reply.useMutation({
    onSuccess: () => {
      utils.feedback.list.invalidate();
      setExpandedId(null);
      setAnswerDraft("");
    },
  });
  const setStatus = trpc.feedback.setStatus.useMutation({
    onSuccess: () => utils.feedback.list.invalidate(),
  });

  const filtered = (items ?? []).filter((f) => {
    if (filter === "all") return true;
    return f.status === filter;
  });

  const statusMeta: Record<string, { label: string; bg: string; color: string }> = {
    new: { label: "Новое", bg: "#fef3c7", color: "#92400e" },
    read: { label: "Прочитано", bg: "#eff6ff", color: "#1e40af" },
    replied: { label: "Отвечено", bg: "#d8f3dc", color: "#386641" },
    archived: { label: "В архиве", bg: "#f1f1f1", color: "#666" },
  };

  const deleteFeedback = trpc.feedback.delete.useMutation({
    onSuccess: () => utils.feedback.list.invalidate(),
  });

  function startReply(f: NonNullable<typeof items>[0]) {
    setExpandedId(f.id);
    setAnswerDraft(f.answer ?? "");
    if (f.status === "new") setStatus.mutate({ id: f.id, status: "read" });
  }

  function submitReply(id: number) {
    if (!answerDraft.trim()) return;
    reply.mutate({ id, answer: answerDraft.trim() });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Mail size={20} style={{ color: "var(--accent)" }} />
          Обращения пользователей
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-2">
          {[
            { key: "all", label: `Все (${items?.length ?? 0})` },
            { key: "new", label: `Новые (${items?.filter((f) => f.status === "new").length ?? 0})` },
            { key: "read", label: `Прочитаны (${items?.filter((f) => f.status === "read").length ?? 0})` },
            { key: "replied", label: `Отвечены (${items?.filter((f) => f.status === "replied").length ?? 0})` },
            { key: "archived", label: `Архив (${items?.filter((f) => f.status === "archived").length ?? 0})` },
          ].map((opt) => (
            <Button key={opt.key} size="sm" variant={filter === opt.key ? "default" : "outline"} onClick={() => setFilter(opt.key)}>
              {opt.label}
            </Button>
          ))}
        </div>

        {isLoading && <div className="text-sm" style={{ color: "var(--text-muted)" }}>Загрузка...</div>}
        {!isLoading && filtered.length === 0 && (
          <div className="text-sm text-center py-8" style={{ color: "var(--text-muted)" }}>Обращений нет</div>
        )}

        <div className="space-y-3">
          {filtered.map((f) => {
            const meta = statusMeta[f.status] || statusMeta.new;
            const isExpanded = expandedId === f.id;
            return (
              <div key={f.id} className="rounded-lg border" style={{ borderColor: "var(--border)" }}>
                <div className="flex items-start justify-between gap-3 p-4 cursor-pointer" onClick={() => (isExpanded ? setExpandedId(null) : startReply(f))}>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap mb-1">
                      <span className="font-medium text-sm">{FEEDBACK_TOPIC_LABELS[f.topic] ?? f.topic}</span>
                      <span className="text-xs px-2 py-0.5 rounded-full font-medium" style={{ background: meta.bg, color: meta.color }}>
                        {meta.label}
                      </span>
                    </div>
                    <div className="text-xs mb-1" style={{ color: "var(--text-muted)" }}>
                      {f.name} · {f.email} · {new Date(f.createdAt).toLocaleDateString("ru-RU")}
                    </div>
                    <p className="text-sm" style={{ color: "var(--text-secondary)" }}>{f.message}</p>
                  </div>
                  <div className="flex gap-1 flex-shrink-0" onClick={(e) => e.stopPropagation()}>
                    {f.status === "archived" ? (
                      <Button size="sm" variant="outline" onClick={() => setStatus.mutate({ id: f.id, status: "new" })}>
                        Вернуть
                      </Button>
                    ) : (
                      <Button size="sm" variant="outline" onClick={() => setStatus.mutate({ id: f.id, status: "archived" })}>
                        В архив
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" onClick={() => { if (confirm("Удалить обращение насовсем? Это необратимо.")) deleteFeedback.mutate({ id: f.id }); }}>
                      <Trash2 size={14} />
                    </Button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="px-4 pb-4 space-y-2" style={{ borderTop: "1px solid var(--border)" }} onClick={(e) => e.stopPropagation()}>
                    {f.answer && (
                      <div className="text-xs mt-3 mb-1" style={{ color: "var(--text-muted)" }}>
                        Уже отвечено {f.answeredAt ? new Date(f.answeredAt).toLocaleDateString("ru-RU") : ""} — можно отредактировать ответ ниже.
                      </div>
                    )}
                    <Textarea
                      value={answerDraft}
                      onChange={(e) => setAnswerDraft(e.target.value)}
                      placeholder="Ваш ответ пользователю..."
                      className="mt-2"
                      rows={4}
                    />
                    <div className="flex gap-2">
                      <Button size="sm" onClick={() => submitReply(f.id)} disabled={!answerDraft.trim() || reply.isPending}>
                        <Reply size={14} className="mr-1" /> {reply.isPending ? "Отправка..." : "Отправить ответ"}
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => setExpandedId(null)}>Закрыть</Button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}

/* Собирает исходный текст заявки в один блок для реального ИИ-парсера рецептов
   (/tools/parse-recipe, api/recipeParser.ts) — тот принимает произвольный текст
   рецепта и распознаёт его. Раньше "Одобрить и опубликовать" пыталось напрямую
   вставить в recipes ТОЛЬКО заголовок и ссылку — без единого ингредиента или шага,
   потому что честная форма на сайте (см. AddRecipeForm.tsx) намеренно ничего не
   "обрабатывает ИИ" сама, а просто присылает текст как есть на модерацию. */
function buildParserPrefillText(s: { rawTitle: string; rawDescription: string | null; rawIngredients: string | null; rawSteps: string | null; rawNotes: string | null }): string {
  const parts = [s.rawTitle];
  if (s.rawDescription) parts.push(s.rawDescription);
  if (s.rawIngredients) parts.push("Ингредиенты:\n" + s.rawIngredients);
  if (s.rawSteps) parts.push("Способ приготовления:\n" + s.rawSteps);
  if (s.rawNotes) parts.push("Заметки автора: " + s.rawNotes);
  return parts.join("\n\n");
}

function ModerationTab() {
  const navigate = useNavigate();
  const utils = trpc.useUtils();
  const [filter, setFilter] = useState<string>("all");
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [rejectNote, setRejectNote] = useState("");
  const [rejectId, setRejectId] = useState<number | null>(null);

  const { data: submissions, isLoading } = trpc.submission.listAll.useQuery();
  const approve = trpc.submission.approve.useMutation({
    onSuccess: () => { utils.submission.listAll.invalidate(); },
  });
  const reject = trpc.submission.reject.useMutation({
    onSuccess: () => { utils.submission.listAll.invalidate(); setRejectId(null); setRejectNote(""); },
  });
  const publishRecipe = trpc.recipe.upsert.useMutation({
    onSuccess: () => { utils.recipe.list.invalidate(); },
  });

  const filtered = (submissions ?? []).filter((s) => {
    if (filter === "all") return true;
    return s.status === filter;
  });

  const statusMeta: Record<string, { label: string; bg: string; color: string; icon: ReactNode }> = {
    draft: { label: "Черновик", bg: "#f3f4f6", color: "#6b7280", icon: <Clock size={14} /> },
    ai_processed: { label: "Обработан ИИ", bg: "#eff6ff", color: "#1e40af", icon: <Sparkles size={14} /> },
    pending: { label: "На проверке", bg: "#fef3c7", color: "#92400e", icon: <Gavel size={14} /> },
    approved: { label: "Одобрен", bg: "#d8f3dc", color: "#386641", icon: <Check size={14} /> },
    rejected: { label: "Отклонён", bg: "#fee2e2", color: "#991b1b", icon: <X size={14} /> },
  };

  // Заявка уже когда-то была обработана (старые записи с прежних времён, когда форма
  // сама вызывала ИИ) — публикуем сразу теми же полями, как и раньше.
  function handleApproveProcessed(s: NonNullable<typeof submissions>[0]) {
    if (!confirm(`Одобрить и опубликовать рецепт «${s.title || s.rawTitle}»?`)) return;
    approve.mutate({ id: s.id });
    publishRecipe.mutate({
      slug: s.slug!,
      title: s.title!,
      subtitle: s.subtitle ?? undefined,
      category: s.category || "sweet",
      categoryLabel: s.categoryLabel ?? undefined,
      abv: s.abv ?? undefined,
      time: s.time ?? undefined,
      difficulty: s.difficulty ?? undefined,
      year: s.year ?? undefined,
      origin: s.origin ?? undefined,
      historyTitle: s.historyTitle ?? undefined,
      historyText: s.historyText ?? undefined,
      tastingColor: s.tastingColor ?? undefined,
      tastingDescription: s.tastingDescription ?? undefined,
      tastingTemp: s.tastingTemp ?? undefined,
      tastingGlass: s.tastingGlass ?? undefined,
      authorName: s.authorName ?? undefined,
      authorDate: s.authorDate ?? undefined,
      sweet: s.sweet ?? undefined,
      sour: s.sour ?? undefined,
      bitter: s.bitter ?? undefined,
      spicy: s.spicy ?? undefined,
      fruity: s.fruity ?? undefined,
      herbal: s.herbal ?? undefined,
    });
  }

  // Обычный случай: заявка содержит только то, что прислал пользователь (заголовок,
  // ссылка или текст рецепта) — передаём её настоящему ИИ-парсеру, который умеет
  // распознавать ингредиенты и шаги, а не публикуем текст как есть. После публикации
  // оттуда парсер сам отметит эту заявку одобренной (см. RecipeParserPage.tsx).
  function handleSendToParser(s: NonNullable<typeof submissions>[0]) {
    navigate("/tools/parse-recipe", { state: { prefillText: buildParserPrefillText(s), submissionId: s.id } });
  }

  function handleReject(id: number) {
    if (!rejectNote.trim()) {
      setRejectId(id);
      return;
    }
    reject.mutate({ id, adminNotes: rejectNote });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Gavel size={20} style={{ color: "var(--accent)" }} />
          Заявки на добавление рецептов
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Filters */}
        <div className="flex flex-wrap gap-2">
          {[
            { key: "all", label: `Все (${submissions?.length ?? 0})` },
            { key: "pending", label: `На проверке (${submissions?.filter((s) => s.status === "pending").length ?? 0})` },
            { key: "approved", label: `Одобрены (${submissions?.filter((s) => s.status === "approved").length ?? 0})` },
            { key: "rejected", label: `Отклонены (${submissions?.filter((s) => s.status === "rejected").length ?? 0})` },
            { key: "draft", label: `Черновики (${submissions?.filter((s) => s.status === "draft").length ?? 0})` },
            { key: "ai_processed", label: `Обработаны ИИ (${submissions?.filter((s) => s.status === "ai_processed").length ?? 0})` },
          ].map((f) => (
            <button
              key={f.key}
              onClick={() => setFilter(f.key)}
              className="px-3 py-1.5 rounded-lg text-sm font-medium transition-all"
              style={{
                background: filter === f.key ? "var(--accent)" : "var(--surface)",
                color: filter === f.key ? "#fff" : "var(--text-secondary)",
                fontFamily: "var(--font-body)",
              }}
            >
              {f.label}
            </button>
          ))}
        </div>

        {isLoading ? (
          <p>Загрузка...</p>
        ) : !filtered.length ? (
          <div className="text-center py-8">
            <AlertCircle size={32} className="mx-auto mb-2" style={{ color: "var(--text-muted)" }} />
            <p style={{ color: "var(--text-muted)" }}>Нет заявок в выбранной категории</p>
          </div>
        ) : (
          <div className="space-y-3">
            {filtered.map((s) => {
              const meta = statusMeta[s.status] || statusMeta.draft;
              const isExpanded = expandedId === s.id;
              return (
                <div
                  key={s.id}
                  className="rounded-xl overflow-hidden"
                  style={{ border: "1px solid var(--border)", background: "var(--bg-primary)" }}
                >
                  {/* Header row */}
                  <div
                    className="flex items-center gap-3 px-4 py-3 cursor-pointer transition-colors hover:opacity-80"
                    onClick={() => setExpandedId(isExpanded ? null : s.id)}
                  >
                    <span
                      className="shrink-0 px-2 py-1 rounded-full text-xs font-medium flex items-center gap-1"
                      style={{ background: meta.bg, color: meta.color }}
                    >
                      {meta.icon} {meta.label}
                    </span>
                    <span className="font-medium text-sm flex-1 truncate" style={{ fontFamily: "var(--font-body)" }}>
                      {s.title || s.rawTitle || "(без названия)"}
                    </span>
                    <span className="text-xs shrink-0" style={{ color: "var(--text-muted)" }}>
                      <User size={12} className="inline mr-1" />
                      {s.authorName || "Аноним"}
                    </span>
                    <span className="text-xs shrink-0" style={{ color: "var(--text-muted)" }}>
                      {s.createdAt ? new Date(s.createdAt).toLocaleDateString("ru-RU") : ""}
                    </span>
                    <Eye size={16} style={{ color: "var(--text-muted)" }} />
                  </div>

                  {/* Expanded details */}
                  {isExpanded && (
                    <div className="px-4 pb-4 space-y-3" style={{ borderTop: "1px solid var(--border)" }}>
                      {/* Raw input */}
                      <div className="pt-3 space-y-2">
                        <h4 className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--accent)" }}>
                          Исходные данные пользователя
                        </h4>
                        {s.rawDescription && (
                          <p className="text-sm" style={{ color: "var(--text-secondary)" }}>{s.rawDescription}</p>
                        )}
                        {s.rawIngredients && (
                          <div>
                            <span className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>Ингредиенты:</span>
                            <pre className="text-sm mt-1 p-2 rounded" style={{ background: "var(--surface)", whiteSpace: "pre-wrap" }}>{s.rawIngredients}</pre>
                          </div>
                        )}
                        {s.rawSteps && (
                          <div>
                            <span className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>Шаги:</span>
                            <pre className="text-sm mt-1 p-2 rounded" style={{ background: "var(--surface)", whiteSpace: "pre-wrap" }}>{s.rawSteps}</pre>
                          </div>
                        )}
                        {s.rawNotes && (
                          <div>
                            <span className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>Заметки:</span>
                            <p className="text-sm mt-1">{s.rawNotes}</p>
                          </div>
                        )}
                      </div>

                      {/* AI-processed data */}
                      {(s.slug || s.title) && (
                        <div className="space-y-2 p-3 rounded-lg" style={{ background: "var(--bg-secondary)", border: "1px solid var(--border)" }}>
                          <h4 className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--accent)" }}>
                            Обработанные данные
                          </h4>
                          <div className="grid grid-cols-2 gap-2 text-sm">
                            <div><span style={{ color: "var(--text-muted)" }}>Slug:</span> {s.slug}</div>
                            <div><span style={{ color: "var(--text-muted)" }}>Категория:</span> {s.categoryLabel || s.category}</div>
                            <div><span style={{ color: "var(--text-muted)" }}>Крепость:</span> {s.abv}</div>
                            <div><span style={{ color: "var(--text-muted)" }}>Время:</span> {s.time}</div>
                            <div><span style={{ color: "var(--text-muted)" }}>Сложность:</span> {s.difficulty}</div>
                            <div><span style={{ color: "var(--text-muted)" }}>Происхождение:</span> {s.origin}</div>
                          </div>
                          {s.tastingDescription && (
                            <p className="text-sm"><span style={{ color: "var(--text-muted)" }}>Описание:</span> {s.tastingDescription}</p>
                          )}
                          {s.historyText && (
                            <p className="text-sm"><span style={{ color: "var(--text-muted)" }}>История:</span> {s.historyText.slice(0, 200)}...</p>
                          )}
                          {/* Taste profile */}
                          <div className="flex flex-wrap gap-2 pt-1">
                            {[
                              ["sweet", "Сладость"],
                              ["sour", "Кислотность"],
                              ["bitter", "Горечь"],
                              ["spicy", "Острота"],
                              ["fruity", "Фруктовость"],
                              ["herbal", "Травянистость"],
                            ].map(([key, label]) => {
                              const val = (s as Record<string, unknown>)[key];
                              if (val === null || val === undefined) return null;
                              return (
                                <span key={key} className="text-xs px-2 py-1 rounded-full" style={{ background: "var(--surface)" }}>
                                  {label}: {val}
                                </span>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Admin notes (if rejected) */}
                      {s.adminNotes && (
                        <div className="p-2 rounded text-sm" style={{ background: "#fee2e2", color: "#991b1b" }}>
                          <strong>Причина отклонения:</strong> {s.adminNotes}
                        </div>
                      )}

                      {/* Actions */}
                      {s.status === "pending" && (
                        <div className="flex flex-wrap gap-2 pt-2">
                          {s.title && s.slug ? (
                            <Button
                              size="sm"
                              onClick={() => handleApproveProcessed(s)}
                              disabled={approve.isPending}
                              style={{ background: "#386641", color: "#fff" }}
                            >
                              <Check size={16} className="mr-1" />
                              {approve.isPending ? "Публикуем..." : "Одобрить и опубликовать"}
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              onClick={() => handleSendToParser(s)}
                              style={{ background: "#386641", color: "#fff" }}
                            >
                              <Sparkles size={16} className="mr-1" />
                              Обработать через ИИ-парсер →
                            </Button>
                          )}
                          {rejectId === s.id ? (
                            <div className="flex items-center gap-2 flex-1">
                              <Input
                                value={rejectNote}
                                onChange={(e) => setRejectNote(e.target.value)}
                                placeholder="Причина отклонения..."
                                className="text-sm"
                              />
                              <Button
                                size="sm"
                                variant="destructive"
                                onClick={() => handleReject(s.id)}
                                disabled={!rejectNote.trim() || reject.isPending}
                              >
                                {reject.isPending ? "..." : "Отклонить"}
                              </Button>
                              <Button size="sm" variant="outline" onClick={() => { setRejectId(null); setRejectNote(""); }}>
                                Отмена
                              </Button>
                            </div>
                          ) : (
                            <Button size="sm" variant="destructive" onClick={() => setRejectId(s.id)}>
                              <X size={16} className="mr-1" /> Отклонить
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/* ═══════════════════════════════════════
   LabelBeforeAfterAdmin — блок "Было/Стало" на вводной странице Этикетки
   (LabelIntroPage.tsx). Раньше "Стало" молча подтягивало первый пример из
   общей витрины labelExamples — непредсказуемо для самого заметного блока
   на странице. Теперь отдельная сущность: администратор загружает СВОЮ пару
   фото (было/стало) осознанно. Публичная страница показывает самую свежую.
   ═══════════════════════════════════════ */
function LabelBeforeAfterAdmin() {
  const utils = trpc.useUtils();
  const { data: pairs, isLoading } = trpc.labelBeforeAfter.list.useQuery();

  const create = trpc.labelBeforeAfter.create.useMutation({
    onSuccess: () => {
      utils.labelBeforeAfter.list.invalidate();
      setBeforeImage("");
      setAfterImage("");
      setTitle("");
    },
  });
  const del = trpc.labelBeforeAfter.delete.useMutation({
    onSuccess: () => utils.labelBeforeAfter.list.invalidate(),
  });

  const [beforeImage, setBeforeImage] = useState("");
  const [beforeUploading, setBeforeUploading] = useState(false);
  const [afterImage, setAfterImage] = useState("");
  const [afterUploading, setAfterUploading] = useState(false);
  const [title, setTitle] = useState("");
  const [error, setError] = useState("");
  const beforeFileRef = useRef<HTMLInputElement>(null);
  const afterFileRef = useRef<HTMLInputElement>(null);

  async function uploadFile(file: File): Promise<string> {
    const token = localStorage.getItem("auth-token") || "";
    const fd = new FormData();
    fd.append("file", file);
    // Тот же generic-загрузчик картинок, что и у примеров этикеток —
    // единственное требование у него — права админа, формат ему не важен.
    const res = await fetch("/api/upload-label-example", {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      body: fd,
    });
    const data = await res.json();
    if (!res.ok || !data.path) throw new Error(data.error || "Не удалось загрузить файл");
    return data.path as string;
  }

  async function handleBeforeUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBeforeUploading(true);
    setError("");
    try {
      setBeforeImage(await uploadFile(file));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ошибка загрузки файла");
    } finally {
      setBeforeUploading(false);
      if (beforeFileRef.current) beforeFileRef.current.value = "";
    }
  }

  async function handleAfterUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setAfterUploading(true);
    setError("");
    try {
      setAfterImage(await uploadFile(file));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ошибка загрузки файла");
    } finally {
      setAfterUploading(false);
      if (afterFileRef.current) afterFileRef.current.value = "";
    }
  }

  function UploadSlot({
    label,
    image,
    uploading,
    fileRef,
    onUpload,
    onClear,
  }: {
    label: string;
    image: string;
    uploading: boolean;
    fileRef: React.RefObject<HTMLInputElement>;
    onUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
    onClear: () => void;
  }) {
    return (
      <div>
        <label className="text-sm font-medium mb-1 block">{label}</label>
        {image ? (
          <div className="flex items-start gap-3 mb-2">
            <img src={image} alt="Превью" className="w-32 rounded-lg border" style={{ borderColor: "var(--border)" }} />
            <Button type="button" variant="outline" size="sm" onClick={onClear}>
              <Trash2 size={14} className="mr-1.5" /> Убрать
            </Button>
          </div>
        ) : (
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" onChange={onUpload} className="hidden" />
        )}
        {!image && (
          <Button type="button" variant="outline" size="sm" disabled={uploading} onClick={() => fileRef.current?.click()}>
            {uploading ? "Загрузка..." : <><Upload size={14} className="mr-1.5" /> Загрузить</>}
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Было / Стало (вводная страница «Этикетка»)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm" style={{ color: "var(--text-muted)" }}>
            Показывается самая свежая пара из добавленных ниже. Отдельно от общей витрины примеров —
            здесь вы осознанно выбираете, что именно попадёт в самый заметный блок страницы.
          </p>
          <div className="grid sm:grid-cols-2 gap-4">
            <UploadSlot label="Было (типовая наклейка)" image={beforeImage} uploading={beforeUploading} fileRef={beforeFileRef} onUpload={handleBeforeUpload} onClear={() => setBeforeImage("")} />
            <UploadSlot label="Стало (сгенерированная этикетка)" image={afterImage} uploading={afterUploading} fileRef={afterFileRef} onUpload={handleAfterUpload} onClear={() => setAfterImage("")} />
          </div>

          <div>
            <label className="text-sm font-medium mb-1 block">Подпись (необязательно)</label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Например: Вишнёвая настойка" />
          </div>

          {error && <p className="text-sm" style={{ color: "#dc2626" }}>{error}</p>}

          <Button
            onClick={() => create.mutate({ beforeImageUrl: beforeImage, afterImageUrl: afterImage, title: title.trim() || undefined })}
            disabled={!beforeImage || !afterImage || create.isPending}
          >
            {create.isPending ? "Сохранение..." : "Сохранить пару"}
          </Button>
        </CardContent>
      </Card>

      {!isLoading && pairs && pairs.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Сохранённые пары ({pairs.length}) — сверху показывается на сайте</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {pairs.map((p) => (
                <div key={p.id} className="rounded-lg overflow-hidden border" style={{ borderColor: "var(--border)" }}>
                  <div className="grid grid-cols-2">
                    <div className="h-32" style={{ background: "var(--surface)" }}>
                      <img src={p.beforeImageUrl} alt="Было" className="w-full h-full object-contain" />
                    </div>
                    <div className="h-32" style={{ background: "var(--surface)" }}>
                      <img src={p.afterImageUrl} alt="Стало" className="w-full h-full object-contain" />
                    </div>
                  </div>
                  <div className="p-3">
                    {p.title && <p className="text-sm font-medium mb-2">{p.title}</p>}
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => { if (confirm("Удалить эту пару?")) del.mutate({ id: p.id }); }}
                    >
                      Удалить
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

/* ═══════════════════════════════════════
   LabelExamplesAdmin — витрина примеров сгенерированных этикеток
   на странице /labels (генератор). Простой список: картинка + промпт +
   удалить, плюс форма добавления. Без редактирования — удалить/добавить
   заново для правки, этого достаточно для того, чем это будет использоваться.
   ═══════════════════════════════════════ */
/* Выбор повода для примера этикетки: пример показывается на странице этого повода. */
function OccasionSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { data: occasions } = trpc.labelOccasion.list.useQuery();
  return (
    <div>
      <label className="text-sm font-medium mb-1 block">Повод (необязательно)</label>
      <select
        className="w-full h-10 rounded-md border px-3 text-sm"
        style={{ background: "var(--bg-card)", borderColor: "var(--border)", color: "var(--text-primary)" }}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">Без повода (только общая витрина)</option>
        {(occasions ?? []).map((o) => (
          <option key={o.slug} value={o.slug}>{o.name}</option>
        ))}
      </select>
    </div>
  );
}

function LabelExamplesAdmin() {
  const utils = trpc.useUtils();
  const { data: examples, isLoading } = trpc.labelExample.list.useQuery();
  const { data: occasionList } = trpc.labelOccasion.list.useQuery();
  const occasionNames = new Map((occasionList ?? []).map((o) => [o.slug, o.name]));

  const create = trpc.labelExample.create.useMutation({
    onSuccess: () => {
      utils.labelExample.list.invalidate();
      setImage("");
      setPrompt("");
      setTitle("");
      setOccasion("");
    },
  });
  const del = trpc.labelExample.delete.useMutation({
    onSuccess: () => utils.labelExample.list.invalidate(),
  });
  const reorder = trpc.labelExample.reorder.useMutation({
    onSuccess: () => utils.labelExample.list.invalidate(),
  });
  const [editingId, setEditingId] = useState<number | null>(null);

  function move(index: number, delta: -1 | 1) {
    if (!examples) return;
    const j = index + delta;
    if (j < 0 || j >= examples.length) return;
    const ids = examples.map((e) => e.id);
    [ids[index], ids[j]] = [ids[j], ids[index]];
    reorder.mutate({ ids });
  }

  const [image, setImage] = useState("");
  const [imageUploading, setImageUploading] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [title, setTitle] = useState("");
  const [occasion, setOccasion] = useState("");
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImageUploading(true);
    setError("");
    try {
      const token = localStorage.getItem("auth-token") || "";
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/upload-label-example", {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        body: fd,
      });
      const data = await res.json();
      if (!res.ok || !data.path) throw new Error(data.error || "Не удалось загрузить файл");
      setImage(data.path);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ошибка загрузки файла");
    } finally {
      setImageUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Добавить пример</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div>
            <label className="text-sm font-medium mb-1 block">Картинка этикетки</label>
            {image ? (
              <div className="flex items-start gap-3 mb-2">
                <img src={image} alt="Превью" className="w-32 rounded-lg border" style={{ borderColor: "var(--border)" }} />
                <Button type="button" variant="outline" size="sm" onClick={() => setImage("")}>
                  <Trash2 size={14} className="mr-1.5" /> Убрать
                </Button>
              </div>
            ) : (
              <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" onChange={handleUpload} className="hidden" id="label-example-upload" />
            )}
            {!image && (
              <Button type="button" variant="outline" size="sm" disabled={imageUploading} onClick={() => fileRef.current?.click()}>
                {imageUploading ? "Загрузка..." : <><Upload size={14} className="mr-1.5" /> Загрузить картинку</>}
              </Button>
            )}
          </div>

          <div>
            <label className="text-sm font-medium mb-1 block">Промпт / описание</label>
            <Textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Например: вишнёвая настойка, минималистичный стиль, тёмно-красные и золотые тона, веточка вишни на этикетке"
              rows={3}
            />
          </div>

          <div>
            <label className="text-sm font-medium mb-1 block">Короткая подпись (необязательно)</label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Например: «Вишнёвая классика»" maxLength={150} />
          </div>

          <OccasionSelect value={occasion} onChange={setOccasion} />

          {error && <p className="text-sm" style={{ color: "#dc2626" }}>{error}</p>}

          <Button
            onClick={() => create.mutate({ imageUrl: image, prompt: prompt.trim(), title: title.trim() || undefined, occasion: occasion || undefined })}
            disabled={!image || !prompt.trim() || create.isPending}
          >
            {create.isPending ? "Сохранение..." : "Добавить пример"}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Текущие примеры ({examples?.length ?? 0})</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <p className="text-sm" style={{ color: "var(--text-muted)" }}>Загрузка...</p>
          ) : !examples || examples.length === 0 ? (
            <p className="text-sm" style={{ color: "var(--text-muted)" }}>Пока нет ни одного примера.</p>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {examples.map((ex, idx) =>
                editingId === ex.id ? (
                  <LabelExampleEditCard key={ex.id} example={ex} onDone={() => setEditingId(null)} />
                ) : (
                  <div key={ex.id} className="rounded-lg overflow-hidden border" style={{ borderColor: "var(--border)" }}>
                    <div className="h-56" style={{ background: "var(--surface)" }}>
                      <img loading="lazy" src={ex.imageUrl} alt={ex.title ?? "Пример этикетки"} className="w-full h-full object-contain" />
                    </div>
                    <div className="p-3">
                      {ex.title && <p className="text-sm font-medium mb-1">{ex.title}</p>}
                      {ex.occasion && <p className="text-xs mb-1" style={{ color: "var(--accent)" }}>Повод: {occasionNames.get(ex.occasion) ?? ex.occasion}</p>}
                      <p className="text-xs line-clamp-3" style={{ color: "var(--text-muted)" }}>{ex.prompt}</p>
                      <div className="flex items-center gap-2 mt-2 flex-wrap">
                        <Button size="sm" variant="outline" onClick={() => setEditingId(ex.id)}>
                          <Pencil size={14} className="mr-1.5" /> Изменить
                        </Button>
                        <Button size="sm" variant="outline" disabled={idx === 0 || reorder.isPending} onClick={() => move(idx, -1)} aria-label="Выше">
                          <ArrowUp size={14} />
                        </Button>
                        <Button size="sm" variant="outline" disabled={idx === examples.length - 1 || reorder.isPending} onClick={() => move(idx, 1)} aria-label="Ниже">
                          <ArrowDown size={14} />
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          onClick={() => { if (confirm("Удалить этот пример?")) del.mutate({ id: ex.id }); }}
                        >
                          Удалить
                        </Button>
                      </div>
                    </div>
                  </div>
                )
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

/* Карточка примера в режиме правки: заменить картинку (необязательно),
   изменить промпт и подпись. */
function LabelExampleEditCard({ example, onDone }: { example: { id: number; imageUrl: string; prompt: string; title: string | null; occasion: string | null }; onDone: () => void }) {
  const utils = trpc.useUtils();
  const [image, setImage] = useState(example.imageUrl);
  const [prompt, setPrompt] = useState(example.prompt);
  const [title, setTitle] = useState(example.title ?? "");
  const [occasion, setOccasion] = useState(example.occasion ?? "");
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const update = trpc.labelExample.update.useMutation({
    onSuccess: () => {
      utils.labelExample.list.invalidate();
      onDone();
    },
    onError: (e) => setError(e.message),
  });

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError("");
    try {
      const token = localStorage.getItem("auth-token") || "";
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/upload-label-example", {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        body: fd,
      });
      const data = await res.json();
      if (!res.ok || !data.path) throw new Error(data.error || "Не удалось загрузить файл");
      setImage(data.path);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ошибка загрузки файла");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  return (
    <div className="rounded-lg border p-3 space-y-3 sm:col-span-2 lg:col-span-3" style={{ borderColor: "var(--accent)" }}>
      <div className="flex items-start gap-3 flex-wrap">
        <img src={image} alt="Превью" className="w-32 rounded-lg border" style={{ borderColor: "var(--border)" }} />
        <div>
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" onChange={handleUpload} className="hidden" />
          <Button type="button" variant="outline" size="sm" disabled={uploading} onClick={() => fileRef.current?.click()}>
            {uploading ? "Загрузка..." : <><Upload size={14} className="mr-1.5" /> Заменить картинку</>}
          </Button>
        </div>
      </div>
      <div>
        <label className="text-sm font-medium mb-1 block">Промпт / описание</label>
        <Textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={4} />
      </div>
      <div>
        <label className="text-sm font-medium mb-1 block">Короткая подпись (необязательно)</label>
        <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={150} />
      </div>
      <OccasionSelect value={occasion} onChange={setOccasion} />
      {error && <p className="text-sm" style={{ color: "#dc2626" }}>{error}</p>}
      <div className="flex gap-2">
        <Button
          onClick={() => update.mutate({ id: example.id, imageUrl: image !== example.imageUrl ? image : undefined, prompt: prompt.trim(), title: title.trim(), occasion })}
          disabled={!prompt.trim() || uploading || update.isPending}
        >
          {update.isPending ? "Сохранение..." : "Сохранить"}
        </Button>
        <Button variant="outline" onClick={onDone} disabled={update.isPending}>Отмена</Button>
      </div>
    </div>
  );
}

function PlaceModerationTab() {
  const utils = trpc.useUtils();
  const [filter, setFilter] = useState<string>("all");
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [rejectNote, setRejectNote] = useState("");
  const [rejectId, setRejectId] = useState<number | null>(null);

  const { data: submissions, isLoading } = trpc.placeSubmission.listAll.useQuery();
  const approve = trpc.placeSubmission.approve.useMutation({
    onSuccess: () => {
      utils.placeSubmission.listAll.invalidate();
      utils.place.list.invalidate();
    },
  });
  const reject = trpc.placeSubmission.reject.useMutation({
    onSuccess: () => { utils.placeSubmission.listAll.invalidate(); setRejectId(null); setRejectNote(""); },
  });

  const filtered = (submissions ?? []).filter((s) => {
    if (filter === "all") return true;
    return s.status === filter;
  });

  const statusMeta: Record<string, { label: string; bg: string; color: string; icon: ReactNode }> = {
    draft: { label: "Черновик", bg: "#f3f4f6", color: "#6b7280", icon: <Clock size={14} /> },
    ai_processed: { label: "Обработан ИИ", bg: "#eff6ff", color: "#1e40af", icon: <Sparkles size={14} /> },
    pending: { label: "На проверке", bg: "#fef3c7", color: "#92400e", icon: <Gavel size={14} /> },
    approved: { label: "Одобрена", bg: "#d8f3dc", color: "#386641", icon: <Check size={14} /> },
    rejected: { label: "Отклонена", bg: "#fee2e2", color: "#991b1b", icon: <X size={14} /> },
  };

  function handleApprove(s: NonNullable<typeof submissions>[0]) {
    if (!s.slug || !s.name) {
      alert("У заявки не заполнены slug или название — отредактируйте данные перед одобрением (пока редактирование заявок не реализовано, отклоните и попросите отправить заново).");
      return;
    }
    if (!confirm(`Одобрить и опубликовать заведение «${s.name}»? Оно сразу появится на барной карте.`)) return;
    approve.mutate({ id: s.id });
  }

  function handleReject(id: number) {
    if (!rejectNote.trim()) {
      setRejectId(id);
      return;
    }
    reject.mutate({ id, adminNotes: rejectNote });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Gavel size={20} style={{ color: "var(--accent)" }} />
          Заявки на добавление заведений
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Filters */}
        <div className="flex flex-wrap gap-2">
          {[
            { key: "all", label: `Все (${submissions?.length ?? 0})` },
            { key: "pending", label: `На проверке (${submissions?.filter((s) => s.status === "pending").length ?? 0})` },
            { key: "approved", label: `Одобрены (${submissions?.filter((s) => s.status === "approved").length ?? 0})` },
            { key: "rejected", label: `Отклонены (${submissions?.filter((s) => s.status === "rejected").length ?? 0})` },
            { key: "draft", label: `Черновики (${submissions?.filter((s) => s.status === "draft").length ?? 0})` },
            { key: "ai_processed", label: `Обработаны ИИ (${submissions?.filter((s) => s.status === "ai_processed").length ?? 0})` },
          ].map((f) => (
            <button
              key={f.key}
              onClick={() => setFilter(f.key)}
              className="px-3 py-1.5 rounded-lg text-sm font-medium transition-all"
              style={{
                background: filter === f.key ? "var(--accent)" : "var(--surface)",
                color: filter === f.key ? "#fff" : "var(--text-secondary)",
                fontFamily: "var(--font-body)",
              }}
            >
              {f.label}
            </button>
          ))}
        </div>

        {isLoading ? (
          <p>Загрузка...</p>
        ) : !filtered.length ? (
          <div className="text-center py-8">
            <AlertCircle size={32} className="mx-auto mb-2" style={{ color: "var(--text-muted)" }} />
            <p style={{ color: "var(--text-muted)" }}>Нет заявок в выбранной категории</p>
          </div>
        ) : (
          <div className="space-y-3">
            {filtered.map((s) => {
              const meta = statusMeta[s.status] || statusMeta.draft;
              const isExpanded = expandedId === s.id;
              return (
                <div
                  key={s.id}
                  className="rounded-xl overflow-hidden"
                  style={{ border: "1px solid var(--border)", background: "var(--bg-primary)" }}
                >
                  <div
                    className="flex items-center gap-3 px-4 py-3 cursor-pointer transition-colors hover:opacity-80"
                    onClick={() => setExpandedId(isExpanded ? null : s.id)}
                  >
                    <span
                      className="shrink-0 px-2 py-1 rounded-full text-xs font-medium flex items-center gap-1"
                      style={{ background: meta.bg, color: meta.color }}
                    >
                      {meta.icon} {meta.label}
                    </span>
                    <span className="font-medium text-sm flex-1 truncate" style={{ fontFamily: "var(--font-body)" }}>
                      {s.name || "(без названия)"}
                    </span>
                    {s.yandexTagStatus && (
                      <span
                        className="shrink-0 px-2 py-1 rounded-full text-xs font-medium"
                        style={
                          s.yandexTagStatus === "has_tag"
                            ? { background: "#d8f3dc", color: "#386641" }
                            : s.yandexTagStatus === "wants_paid"
                            ? { background: "#fef3c7", color: "#92400e" }
                            : { background: "#f3f4f6", color: "#6b7280" }
                        }
                        title="Что заявитель сам указал про тег «Настойки» на Яндекс.Картах — это не финальная проверка, только для сортировки очереди"
                      >
                        {s.yandexTagStatus === "has_tag" ? "Тег уже есть" : s.yandexTagStatus === "wants_paid" ? "Готовы поддержать" : "Ждёт тега"}
                      </span>
                    )}
                    <span className="text-xs shrink-0" style={{ color: "var(--text-muted)" }}>
                      <User size={12} className="inline mr-1" />
                      {s.authorName || "Аноним"}
                    </span>
                    <span className="text-xs shrink-0" style={{ color: "var(--text-muted)" }}>
                      {s.createdAt ? new Date(s.createdAt).toLocaleDateString("ru-RU") : ""}
                    </span>
                    <Eye size={16} style={{ color: "var(--text-muted)" }} />
                  </div>

                  {isExpanded && (
                    <div className="px-4 pb-4 space-y-3" style={{ borderTop: "1px solid var(--border)" }}>
                      <div className="pt-3 space-y-2">
                        <h4 className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--accent)" }}>
                          Исходные данные
                        </h4>
                        {s.rawUrl && (
                          <p className="text-sm">
                            <span style={{ color: "var(--text-muted)" }}>Ссылка:</span>{" "}
                            <a href={s.rawUrl} target="_blank" rel="noreferrer" style={{ color: "var(--accent)" }}>{s.rawUrl}</a>
                          </p>
                        )}
                        {s.rawCoords && (
                          <p className="text-sm"><span style={{ color: "var(--text-muted)" }}>Координаты:</span> {s.rawCoords}</p>
                        )}
                        {s.rawAddress && (
                          <p className="text-sm"><span style={{ color: "var(--text-muted)" }}>Адрес:</span> {s.rawAddress}</p>
                        )}
                        {s.rawReviews && (
                          <div>
                            <span className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>Отзывы (вставленные):</span>
                            <pre className="text-sm mt-1 p-2 rounded" style={{ background: "var(--surface)", whiteSpace: "pre-wrap" }}>{s.rawReviews}</pre>
                          </div>
                        )}
                        {s.rawNotes && (
                          <p className="text-sm"><span style={{ color: "var(--text-muted)" }}>Заметки:</span> {s.rawNotes}</p>
                        )}
                      </div>

                      {(s.slug || s.name) && (
                        <div className="space-y-2 p-3 rounded-lg" style={{ background: "var(--bg-secondary)", border: "1px solid var(--border)" }}>
                          <h4 className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--accent)" }}>
                            Обработанные данные
                          </h4>
                          <div className="grid grid-cols-2 gap-2 text-sm">
                            <div><span style={{ color: "var(--text-muted)" }}>Slug:</span> {s.slug}</div>
                            <div><span style={{ color: "var(--text-muted)" }}>Город:</span> {s.city}</div>
                            <div><span style={{ color: "var(--text-muted)" }}>Метро:</span> {s.metro}</div>
                            <div><span style={{ color: "var(--text-muted)" }}>Часы:</span> {s.hours}</div>
                            <div><span style={{ color: "var(--text-muted)" }}>Широта:</span> {s.lat ?? "—"}</div>
                            <div><span style={{ color: "var(--text-muted)" }}>Долгота:</span> {s.lng ?? "—"}</div>
                          </div>
                          {s.description && (
                            <p className="text-sm"><span style={{ color: "var(--text-muted)" }}>Описание:</span> {s.description}</p>
                          )}
                          {s.externalSummary && (
                            <p className="text-sm"><span style={{ color: "var(--text-muted)" }}>Резюме из отзывов:</span> {s.externalSummary}</p>
                          )}
                          {Array.isArray(s.externalPros) && s.externalPros.length > 0 && (
                            <div className="flex flex-wrap gap-2">
                              {s.externalPros.map((p, i) => (
                                <span key={i} className="text-xs px-2 py-1 rounded-full" style={{ background: "#d8f3dc", color: "#386641" }}>+ {p}</span>
                              ))}
                            </div>
                          )}
                          {Array.isArray(s.externalCons) && s.externalCons.length > 0 && (
                            <div className="flex flex-wrap gap-2">
                              {s.externalCons.map((c, i) => (
                                <span key={i} className="text-xs px-2 py-1 rounded-full" style={{ background: "#fee2e2", color: "#991b1b" }}>− {c}</span>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      {s.adminNotes && (
                        <div className="p-2 rounded text-sm" style={{ background: "#fee2e2", color: "#991b1b" }}>
                          <strong>Причина отклонения:</strong> {s.adminNotes}
                        </div>
                      )}

                      {s.status === "pending" && (
                        <div className="flex flex-wrap gap-2 pt-2">
                          <Button
                            size="sm"
                            onClick={() => handleApprove(s)}
                            disabled={approve.isPending}
                            style={{ background: "#386641", color: "#fff" }}
                          >
                            <Check size={16} className="mr-1" />
                            {approve.isPending ? "Публикуем..." : "Одобрить и опубликовать"}
                          </Button>
                          {rejectId === s.id ? (
                            <div className="flex items-center gap-2 flex-1">
                              <Input
                                value={rejectNote}
                                onChange={(e) => setRejectNote(e.target.value)}
                                placeholder="Причина отклонения..."
                                className="text-sm"
                              />
                              <Button size="sm" variant="destructive" onClick={() => handleReject(s.id)} disabled={reject.isPending}>
                                Подтвердить
                              </Button>
                            </div>
                          ) : (
                            <Button size="sm" variant="outline" onClick={() => handleReject(s.id)}>
                              <X size={16} className="mr-1" /> Отклонить
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function Field({ label, value, onChange, placeholder, onPaste }: { label: string; value: string | number; onChange: (v: string) => void; placeholder?: string; onPaste?: (e: React.ClipboardEvent<HTMLInputElement>) => void }) {
  return (
    <div>
      <Label className="text-xs">{label}</Label>
      <Input value={value} onChange={(e) => onChange(e.target.value)} onPaste={onPaste} placeholder={placeholder} className="mt-1" />
    </div>
  );
}
function Area({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <div>
      <Label className="text-xs">{label}</Label>
      <Textarea value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="mt-1 min-h-[60px]" />
    </div>
  );
}
const roleLabels: Record<string, string> = {
  user: "Пользователь",
  editor: "Редактор",
  admin: "Админ",
};

const roleColors: Record<string, string> = {
  user: "#6b7280",
  editor: "#2563eb",
  admin: "#dc2626",
};

/* Строка таблицы пользователей вынесена в отдельный компонент, чтобы у полей
   ввода "выдать запросы" / "начислить баланс" было своё локальное состояние —
   иначе один инпут на всю таблицу путал бы значения между строками. */
function UserRow({
  u,
  busy,
  onRoleChange,
  onDelete,
  onGrantBalance,
}: {
  u: { id: number; name: string | null; email: string; role: string; createdAt: Date | string; balanceKopecks: number };
  busy: boolean;
  onRoleChange: (role: string) => void;
  onDelete: () => void;
  onGrantBalance: (amountRub: number) => void;
}) {
  const [balanceAmount, setBalanceAmount] = useState(100);

  return (
    <TableRow>
      <TableCell>{u.id}</TableCell>
      <TableCell>{u.name ?? "—"}</TableCell>
      <TableCell>{u.email}</TableCell>
      <TableCell>
        <span
          className="px-2 py-0.5 rounded-full text-xs font-medium text-white"
          style={{ background: roleColors[u.role] ?? "#6b7280" }}
        >
          {roleLabels[u.role] ?? u.role}
        </span>
      </TableCell>
      <TableCell>
        {new Date(u.createdAt).toLocaleDateString("ru-RU")}
      </TableCell>
      <TableCell>
        <div className="flex items-center gap-1">
          <span className="text-sm" style={{ minWidth: 40 }}>{(u.balanceKopecks / 100).toFixed(0)} ₽</span>
          <input
            type="number"
            min={1}
            value={balanceAmount}
            onChange={(e) => setBalanceAmount(Number(e.target.value))}
            className="w-16 text-sm rounded px-1 py-0.5"
            style={{ border: "1px solid var(--border)", background: "var(--bg-card)", color: "var(--text-primary)" }}
          />
          <button
            disabled={busy || balanceAmount < 1}
            onClick={() => onGrantBalance(balanceAmount)}
            className="text-xs px-2 py-1 rounded transition-opacity hover:opacity-70 disabled:opacity-40"
            style={{ background: "#dcfce7", color: "#166534", border: "1px solid #86efac" }}
          >
            Начислить
          </button>
        </div>
      </TableCell>
      <TableCell>
        <div className="flex gap-2">
          <select
            value={u.role}
            onChange={(e) => onRoleChange(e.target.value)}
            className="text-sm rounded px-2 py-1"
            style={{ border: "1px solid var(--border)", background: "var(--bg-card)", color: "var(--text-primary)" }}
          >
            <option value="user">Пользователь</option>
            <option value="editor">Редактор</option>
            <option value="admin">Админ</option>
          </select>
          <button
            onClick={onDelete}
            className="text-sm px-2 py-1 rounded transition-opacity hover:opacity-70"
            style={{ background: "#fee2e2", color: "#991b1b", border: "1px solid #fca5a5" }}
          >
            Удалить
          </button>
        </div>
      </TableCell>
    </TableRow>
  );
}

/* ── Модерация комментариев: список всех, с автором и рецептом, удаление любого ── */
function CommentsModerationTab() {
  const utils = trpc.useUtils();
  const { data: items, isLoading } = trpc.comment.listAll.useQuery();

  const deleteComment = trpc.comment.delete.useMutation({
    onSuccess: () => utils.comment.listAll.invalidate(),
    onError: (err) => alert("Не удалось удалить: " + err.message),
  });

  return (
    <div>
      <h2 className="text-xl font-bold mb-4" style={{ fontFamily: "var(--font-heading)" }}>
        Комментарии ({items?.length ?? 0})
      </h2>
      {isLoading && <p style={{ color: "var(--text-muted)" }}>Загрузка...</p>}
      <div className="space-y-3">
        {(items ?? []).map((c) => (
          <div key={c.id} className="rounded-xl p-4" style={{ background: "var(--bg-card)", border: "1px solid var(--border)" }}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap text-sm mb-1" style={{ color: "var(--text-muted)" }}>
                  <span className="font-medium" style={{ color: "var(--text-primary)" }}>
                    {c.authorName ?? "Аноним"}
                  </span>
                  <span>· {c.recipeTitle ?? `рецепт #${c.recipeId}`}</span>
                  <span>· {c.createdAt ? new Date(c.createdAt).toLocaleDateString("ru-RU") : ""}</span>
                </div>
                <p className="text-base" style={{ color: "var(--text-secondary)", lineHeight: 1.6 }}>
                  {c.text}
                </p>
              </div>
              <button
                onClick={() => { if (confirm("Удалить комментарий?")) deleteComment.mutate({ id: c.id }); }}
                className="shrink-0 text-sm px-3 py-1.5 rounded transition-opacity hover:opacity-70"
                style={{ background: "#fee2e2", color: "#991b1b", border: "1px solid #fca5a5" }}
              >
                Удалить
              </button>
            </div>
          </div>
        ))}
        {!isLoading && (items ?? []).length === 0 && (
          <p style={{ color: "var(--text-muted)" }}>Комментариев пока нет.</p>
        )}
      </div>
    </div>
  );
}

function UsersTab() {
  const { data: usersList, refetch } = trpc.user.list.useQuery();
  const setRoleMutation = trpc.user.setRole.useMutation({ onSuccess: () => refetch() });
  const deleteMutation = trpc.user.delete.useMutation({ onSuccess: () => refetch() });
  const grantBalanceMutation = trpc.user.grantBalance.useMutation({
    onSuccess: () => refetch(),
    onError: (err) => alert("Ошибка: " + err.message),
  });

  const busy = grantBalanceMutation.isPending;

  return (
    <div>
      <h2 className="text-xl font-bold mb-4" style={{ fontFamily: "var(--font-heading)" }}>
        Пользователи ({usersList?.length ?? 0})
      </h2>
      <div className="rounded-xl overflow-hidden" style={{ border: "1px solid var(--border)" }}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>ID</TableHead>
              <TableHead>Имя</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Роль</TableHead>
              <TableHead>Дата регистрации</TableHead>
              <TableHead>Баланс</TableHead>
              <TableHead>Действия</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(usersList ?? []).map((u) => (
              <UserRow
                key={u.id}
                u={u}
                busy={busy}
                onRoleChange={(role) => setRoleMutation.mutate({ userId: Number(u.id), role: role as "user" | "editor" | "admin" })}
                onDelete={() => { if (confirm(`Удалить ${u.email}?`)) deleteMutation.mutate({ userId: Number(u.id) }); }}
                onGrantBalance={(amountRub) => grantBalanceMutation.mutate({ userId: Number(u.id), amountRub })}
              />
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}