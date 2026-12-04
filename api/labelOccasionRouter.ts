import { z } from "zod";
import { createRouter, publicQuery } from "./middleware";
import { COMMON_FAQ, findOccasion, occasionSummaries } from "./lib/labelOccasions";

/* Поводы для подарочных этикеток — статический контент (api/lib/labelOccasions.ts). */
export const labelOccasionRouter = createRouter({
  list: publicQuery.query(() => occasionSummaries()),

  get: publicQuery.input(z.object({ slug: z.string().min(1).max(60) })).query(({ input }) => {
    const occasion = findOccasion(input.slug);
    if (!occasion) return null;
    return { ...occasion, faq: [occasion.faqExtra, ...COMMON_FAQ] };
  }),
});
