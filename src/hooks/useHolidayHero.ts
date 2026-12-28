import { trpc } from "@/providers/trpc";

declare global {
  interface Window {
    __HOLIDAY__?: number;
  }
}

/**
 * Включён ли праздничный раздел на главной. Сервер кладёт флаг в страницу
 * (window.__HOLIDAY__), поэтому на первом кадре раздел уже на месте; запрос
 * потом уточняет состояние, если админ переключил его, пока страница открыта.
 */
export function useHolidayHero(): boolean {
  const { data } = trpc.siteSettings.get.useQuery(undefined, { staleTime: 60_000 });
  if (data) return data.holidayHero;
  return typeof window !== "undefined" && window.__HOLIDAY__ === 1;
}
