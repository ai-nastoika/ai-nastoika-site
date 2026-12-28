import { eq } from "drizzle-orm";
import { getDb } from "../queries/connection";
import { siteSettings } from "@db/schema";

/**
 * Простые настройки сайта (таблица site_settings). Значения кэшируются в
 * памяти на 30 секунд: главную открывают часто, а переключают настройку
 * раз в сезон. После записи кэш сбрасывается сразу.
 */
const TTL_MS = 30_000;
const cache = new Map<string, { value: string; at: number }>();

export const HOLIDAY_HERO_KEY = "holiday_hero";

export async function getSetting(key: string): Promise<string> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const rows = await getDb().select({ value: siteSettings.value }).from(siteSettings).where(eq(siteSettings.key, key)).limit(1);
  const value = rows[0]?.value ?? "";
  cache.set(key, { value, at: Date.now() });
  return value;
}

export async function setSetting(key: string, value: string): Promise<void> {
  await getDb()
    .insert(siteSettings)
    .values({ key, value })
    .onDuplicateKeyUpdate({ set: { value } });
  cache.set(key, { value, at: Date.now() });
}

export async function isHolidayHeroOn(): Promise<boolean> {
  return (await getSetting(HOLIDAY_HERO_KEY)) === "1";
}
