/* Клиент для генерации изображений через Timeweb AI Gateway.
   ВАЖНО: в отличие от текстовых моделей (api/lib/aiClient.ts), генерация
   изображений официально не задокументирована как часть AI Gateway (только
   как функция управляемых "AI-агентов") — реализация ниже предполагает
   стандартный OpenAI-совместимый эндпоинт images.generate. Перед боевым
   использованием стоит один раз проверить его вручную (curl/PowerShell),
   как и для текстовых моделей — см. переписку по подключению.

   /v1/images/edits (editImage ниже) — проверен вручную через curl,
   подтверждённо работает (GPT Image 2 через Timeweb Gateway).

   Переменные окружения:
   AI_API_KEY       — тот же ключ AI Gateway, что и для текста
   AI_IMAGE_API_URL — по умолчанию https://api.timeweb.ai/v1/images/generations
   AI_IMAGE_EDIT_API_URL — по умолчанию https://api.timeweb.ai/v1/images/edits
   AI_IMAGE_MODEL   — обязательна, точный slug модели из панели (например, Gemini image-preview)
*/

/* Собирает финальный промпт для /images/edits из описания + стиля + текста
   на этикетке с указанием, в какой части бутылки его разместить. В отличие
   от buildLabelPrompt в labelGeneratorRouter.ts (генерация "с нуля", плоская
   картинка этикетки) — здесь модель редактирует РЕАЛЬНОЕ фото, поэтому язык
   промпта другой: "add a label to this bottle", а не "flat printable
   artwork". */
export function buildPhotoEditPrompt(input: {
  description: string;
  style?: string;
  labelText?: string;
  textPlacement?: "top" | "middle" | "bottom";
}): string {
  const parts: string[] = [input.description.trim()];

  if (input.style?.trim()) {
    parts.push(`Overall style: ${input.style.trim()}`);
  }

  if (input.labelText?.trim()) {
    const placementPhrase =
      input.textPlacement === "top"
        ? "in the upper part of the label/bottle"
        : input.textPlacement === "bottom"
        ? "in the lower part of the label/bottle"
        : "in the middle of the label/bottle";
    parts.push(
      `Add the exact text "${input.labelText.trim()}" positioned ${placementPhrase}, large and clearly legible, ` +
        "in elegant lettering that matches the overall style, with enough contrast against the background so every letter is fully readable"
    );
  }

  return parts.join(". ");
}

export type GeneratedImage = { imageBase64?: string; imageUrl?: string };

export async function generateImage(
  prompt: string,
  size: string,
  // Другая модель (например, для картинок рецептов) и без quality, если эта
  // настройка актуальна только для GPT Image 2 из примера Timeweb.
  opts: { model?: string; sendQuality?: boolean } = {}
): Promise<GeneratedImage> {
  const apiKey = process.env.AI_API_KEY;
  const apiUrl = process.env.AI_IMAGE_API_URL || "https://api.timeweb.ai/v1/images/generations";
  const model = opts.model || process.env.AI_IMAGE_MODEL;

  if (!apiKey) {
    throw new Error("Генерация изображений недоступна: не задан AI_API_KEY на сервере");
  }
  if (!model) {
    throw new Error("Генерация изображений недоступна: не задан AI_IMAGE_MODEL на сервере");
  }

  const res = await fetch(apiUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    // Подтверждено примером из панели Timeweb (GPT Image 2): модель принимает
    // только фиксированный набор размеров (1024x1024, 1024x1536, 1536x1024),
    // а не произвольные пропорции — quality:"low" как в примере Timeweb.
    body: JSON.stringify({ model, prompt, n: 1, size, ...(opts.sendQuality === false ? {} : { quality: "low" }) }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    if (errText.includes("safety system") || errText.includes("rejected by the safety")) {
      throw new Error(
        "Настройки безопасности ИИ-модели не позволяют сгенерировать изображение по вашему описанию. " +
          "Попробуйте изменить описание или начните заново. Плата за запрос не взималась."
      );
    }
    throw new Error(`Ошибка генерации изображения (${res.status}): ${errText.slice(0, 200)}`);
  }

  const json = (await res.json()) as { data?: { b64_json?: string; url?: string }[] };
  const item = json.data?.[0];

  if (item?.b64_json) return { imageBase64: item.b64_json };
  if (item?.url) return { imageUrl: item.url };

  throw new Error("ИИ не вернул изображение — попробуйте ещё раз или измените описание");
}

/* Редактирование существующего фото по текстовой инструкции (GPT Image 2
   /images/edits) — в отличие от generateImage (с нуля, фиксированные
   размеры), здесь на входе реальное фото пользователя, и модель сама
   определяет размер выходного изображения по входному (не форсируем один
   из трёх фиксированных размеров — они актуальны только для generateImage).
   mimeType обязателен явно — без него Blob уходит без Content-Type у части
   multipart-запроса, что API может трактовать как ошибку формата. */
export async function editImage(prompt: string, imageBuffer: Buffer, filename: string, mimeType: string): Promise<GeneratedImage> {
  const apiKey = process.env.AI_API_KEY;
  const apiUrl = process.env.AI_IMAGE_EDIT_API_URL || "https://api.timeweb.ai/v1/images/edits";
  const model = process.env.AI_IMAGE_MODEL;

  if (!apiKey) {
    throw new Error("Редактирование изображений недоступно: не задан AI_API_KEY на сервере");
  }
  if (!model) {
    throw new Error("Редактирование изображений недоступно: не задан AI_IMAGE_MODEL на сервере");
  }

  const form = new FormData();
  form.append("model", model);
  form.append("prompt", prompt);
  form.append("n", "1");
  form.append("image[]", new Blob([new Uint8Array(imageBuffer)], { type: mimeType }), filename);

  const res = await fetch(apiUrl, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    if (errText.includes("safety system") || errText.includes("rejected by the safety")) {
      throw new Error(
        "Настройки безопасности ИИ-модели не позволяют обработать это фото или описание. " +
          "Попробуйте другое фото или измените описание. Плата за запрос не взималась."
      );
    }
    throw new Error(`Ошибка редактирования изображения (${res.status}): ${errText.slice(0, 200)}`);
  }

  const json = (await res.json()) as { data?: { b64_json?: string; url?: string }[] };
  const item = json.data?.[0];

  if (item?.b64_json) return { imageBase64: item.b64_json };
  if (item?.url) return { imageUrl: item.url };

  throw new Error("ИИ не вернул изображение — попробуйте ещё раз или измените описание");
}

/* Некоторые модели через шлюз возвращают не base64, а временную ссылку на
   картинку у себя (item.url) — такие ссылки часто недолговечны (истекают
   через какое-то время) и не всегда отдают CORS-заголовки. Из-за этого
   скачивание на фронтенде (fetch + blob, см. LabelGeneratorPage.tsx) тихо
   падало, а после истечения срока ссылка переставала открываться вовсе —
   значит, доверять ей на будущее нельзя, картинку нужно забрать себе сразу.
   Эта функция гарантирует: дальше по коду всегда есть base64, никогда
   голая внешняя ссылка. Используется и в labelGeneratorRouter.ts, и в
   recipeParser.ts — не размножаем одну и ту же защиту в двух местах. */
export async function ensureImageBase64(image: GeneratedImage): Promise<string> {
  if (image.imageBase64) return image.imageBase64;
  if (image.imageUrl) {
    const res = await fetch(image.imageUrl);
    if (!res.ok) {
      throw new Error(`Не удалось скачать сгенерированное изображение по временной ссылке (HTTP ${res.status})`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.toString("base64");
  }
  throw new Error("Модель не вернула изображение");
}
