import { z } from "zod";
import { createRouter, publicQuery, adminQuery } from "./middleware";
import { HOLIDAY_HERO_KEY, isHolidayHeroOn, setSetting } from "./lib/siteSettings";

/* Переключатели сайта. Читать может любой (главная решает, показывать ли
   праздничный раздел), менять — только админ. */
export const siteSettingsRouter = createRouter({
  get: publicQuery.query(async () => ({ holidayHero: await isHolidayHeroOn() })),

  setHolidayHero: adminQuery
    .input(z.object({ enabled: z.boolean() }))
    .mutation(async ({ input }) => {
      await setSetting(HOLIDAY_HERO_KEY, input.enabled ? "1" : "0");
      return { holidayHero: input.enabled };
    }),
});
