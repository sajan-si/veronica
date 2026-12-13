import { analyzeLabelColumns, analyzeLabelRetry, printedBasis } from "@/lib/labelColumns.mjs";
import { rawLabelSchema, parseRawPanel, macroMassConflict } from "@/lib/rawLabel.mjs";
import { preprocessLabel, extractLabelEvidence, checkPhotoIngredients } from "@/lib/labelOcr.mjs";
import { inspectEvidence, reconcileEvidence } from "@/lib/ocrEvidence.mjs";

export const config = {
  api: {
    bodyParser: false,
  },
};

const MODEL_NAME = "qwen/qwen3.8-27b";

// Model coordinates are only a crop hint, never evidence for nutrition values.
// Next.js already installs sharp as an optional dependency; fall back to the
// original image if the runtime cannot decode or crop the uploaded photo.
async function cropNutritionPanel(buffer, box) {
  if (!Array.isArray(box) || box.length !== 4 || !box.every(n => Number.isFinite(n) && n >= 0 && n <= 1000)) return null;
  const [x1, y1, x2, y2] = box;
  if (x2 - x1 < 30 || y2 - y1 < 30 || (x2 - x1) * (y2 - y1) > 950000) return null;
  try {
    const { default: sharp } = await import("sharp");
    const { data, info } = await sharp(buffer, { limitInputPixels: 25_000_000 })
      .rotate().toBuffer({ resolveWithObject: true });
    const left = Math.max(0, Math.floor((x1 - 35) * info.width / 1000));
    const top = Math.max(0, Math.floor((y1 - 35) * info.height / 1000));
    const right = Math.min(info.width, Math.ceil((x2 + 35) * info.width / 1000));
    const bottom = Math.min(info.height, Math.ceil((y2 + 35) * info.height / 1000));
    if (right - left < 32 || bottom - top < 32) return null;
    const cropped = await sharp(data, { limitInputPixels: 25_000_000 })
      .extract({ left, top, width: right - left, height: bottom - top })
      .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: false })
      .jpeg({ quality: 90 }).toBuffer();
    return `data:image/jpeg;base64,${cropped.toString("base64")}`;
  } catch {
    return null;
  }
}

function cleanJson(text) {
  if (!text || typeof text !== "string") {
    return null;
  }

  const cleaned = text
    .replace(/^\s*```json\s*/i, "")
    .replace(/^\s*```\s*/i, "")
    .replace(/\s*```\s*$/i, "")
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);

    if (!match) {
      return null;
    }

    try {
      return JSON.parse(match[0]);
    } catch {
      return null;
    }
  }
}

const transcriptionProperties = {
  is_food_product: { type: "boolean" },
  product_name: { type: "string" },
  product_category: { type: "string" },
  nutrition: rawLabelSchema,
};
const transcriptionSchema = {
  type: "object",
  additionalProperties: false,
  properties: transcriptionProperties,
  required: Object.keys(transcriptionProperties),
};

const foodAnalysisSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    ...transcriptionProperties,
    package_quantity: { type: ["string", "null"] },
    allergens: { type: ["string", "null"] },
    ingredients: {
      type: "array",
      items: { type: "string" },
    },
    major_ingredients: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          name: { type: "string" },
          percentage: { type: ["number", "null"] },
          amount_g_per_serving: { type: ["number", "null"] },
        },
        required: [
          "name",
          "percentage",
          "amount_g_per_serving",
        ],
      },
    },
    harmful_ingredients: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          name: { type: "string" },
          impact: { type: "string" },
        },
        required: ["name", "impact"],
      },
    },
    summary: { type: "string" },
    user_specific_summary: { type: "string" },
    ingredient_explanations: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          name: { type: "string" },
          purpose: { type: "string" },
          explanation: { type: "string" },
        },
        required: ["name", "purpose", "explanation"],
      },
    },
  },
  required: [
    "is_food_product",
    "product_name",
    "product_category",
    "package_quantity",
    "allergens",
    "nutrition",
    "ingredients",
    "major_ingredients",
    "harmful_ingredients",
    "summary",
    "user_specific_summary",
    "ingredient_explanations",
  ],
};

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({
      success: false,
      error: "Method not allowed",
    });
  }

  // Leave time for the HTTP response and never stack multiple full budgets.
  const deadline = Date.now() + 24000;
  const remaining = () => Math.max(0, deadline - Date.now());
  let imagePath;
  try {
    const apiKey = process.env.GROQ_API_KEY;
    const fallbackKey = process.env.VERONICA_FALLBACK_OPENAI_API_KEY;
    const fallbackModel = process.env.VERONICA_FALLBACK_VISION_MODEL;

    if (!apiKey && !(fallbackKey && fallbackModel)) {
      return res.status(500).json({
        success: false,
        error: "Groq API key is not configured.",
      });
    }

    const formidable = (await import("formidable")).default;

    const form = formidable({
      multiples: false,
      maxFileSize: 3 * 1024 * 1024,
      maxTotalFileSize: 3 * 1024 * 1024,
      maxFiles: 1,
      maxFieldsSize: 16 * 1024,
      filter: ({ mimetype }) =>
        ["image/jpeg", "image/png", "image/webp"].includes(mimetype),
    });

    const [, files] = await form.parse(req);

    const uploadedImage = files.image;

    const imageFile = Array.isArray(uploadedImage)
      ? uploadedImage[0]
      : uploadedImage;

    if (!imageFile) {
      return res.status(400).json({
        success: false,
        error: "No image uploaded.",
      });
    }

    const fs = await import("fs");

    imagePath = imageFile.filepath || imageFile.path;

    if (!imagePath || !fs.existsSync(imagePath)) {
      return res.status(400).json({
        success: false,
        error: "Uploaded image is invalid.",
      });
    }

    const originalBuffer = await fs.promises.readFile(imagePath);
    const prepared = await preprocessLabel(originalBuffer);
    const imageBuffer = prepared.buffer;

    const prompt = `
You are Veronica, a careful food-package analysis assistant.

First determine whether the uploaded image actually shows a food or beverage product/package or a readable food label.

A valid image must contain a food/beverage product or its packaging/label. Examples include a packaged snack, biscuit packet, cereal box, beverage bottle, yogurt/dairy package, sauce, frozen food, or a clear ingredients/nutrition label.

If the image is unrelated to food (for example a laptop, phone, person, room, animal, vehicle, scenery, document unrelated to food, or any other non-food object), set "is_food_product" to false. In that case:
- Do not assign a health rating.
- Set "product_name" to "Unknown product".
- Set "product_category" to "Unknown".
- Return empty arrays for ingredients, major_ingredients, harmful_ingredients, and ingredient_explanations.
- Set nutrition fields to null where applicable.
- Set summary to a short message explaining that Veronica needs a food/beverage product or food label.
- Set user_specific_summary to an empty string.

Only if the image is actually a food/beverage product or food label should you perform the full analysis below.

Analyze the food product shown in the uploaded image.

Read only information that is actually visible in the image. Carefully inspect:
- Product name
- Net package quantity / pack size (for example 200 g, 1 kg, 500 ml) when visibly printed
- The complete visible ingredient list, in the order shown
- Major ingredients worth highlighting
- Nutrition Facts
- Serving size
- The exact nutrition-panel basis: whether the values are "per serving", "per container", "per 100 g", or "per 100 ml"
- Calories
- Total fat
- Saturated fat
- Trans fat
- Carbohydrates
- Fiber
- Total sugar
- Added sugar
- Protein
- Sodium
- Allergens
- Preservatives
- Artificial colors
- Other additives

Tasks:

1. Decide whether this is a food/beverage product or food label and set "is_food_product" accordingly. Never treat an unrelated object as a food product.

2. Do not generate any rating, score, grade, or consumption-frequency recommendation. The server calculates nutrition grades using fixed rules.

3. Classify the product into a concise broad food category such as chips, biscuits, cereals, yogurt, dairy, beverages, sauces, frozen foods, snacks, or another specific category supported by the package. Do not invent a category.

4. Identify concerning or potentially harmful ingredients. Do not call an ingredient harmful merely because it is unfamiliar. Explain the relevant concern.

5. Consider:
- Added sugar
- Saturated fat
- Trans fat
- Sodium
- Preservatives
- Artificial colors
- Allergens
- Highly processed ingredients

6. Give a concise overall health summary in 2-3 sentences. Do not write a long paragraph.

7. Extract the visible ingredient list into "ingredients". Preserve the ingredient names as written, in order. Do not invent ingredients.

8. Select the most important ingredients to highlight in "major_ingredients". Use the visible ingredient list as the source.

9. Describe the visible nutrition facts without making consumption-frequency recommendations.

10. Always return an empty user_specific_summary. Do not generate nutrient amounts in summaries.

11. For "ingredient_explanations", explain only notable additives, preservatives, sweeteners, colors, emulsifiers, flavor enhancers, or other ingredients actually visible in the ingredient list. Keep each explanation short. Return an empty array when none are notable.

IMPORTANT DATA RULES:

- "is_food_product" must be false for unrelated images such as laptops, phones, people, rooms, vehicles, scenery, animals, or non-food documents.
- Never assign a health rating to a non-food image.
- Some wrappers print quantities as a paragraph. Collect each nutrient and its unit under the printed basis, such as "Nutrition Information (per 100 g)". Keep the separate "% RDA per serve" paragraph under its own heading. A serving-size line alone does not introduce a quantity column.
- Transcribe every visible nutrition column separately, with its exact heading. Use the horizontal position of each value under its heading. Do not repeat headings in text. For each column return a literal text string containing nutrient names immediately followed by their printed quantities and units, in the printed order. Do not use JSON keys for individual nutrients. For paragraph labels preserve the literal sentence order. For tables repeat each printed row name with only the value under this column; put each row on its own line. Keep %RDA/%DV in their own column. The server, not you, maps names to nutrition fields. Use an empty columns array when no panel is readable.
- Keep split headers together. For example, "per" above "100g" is "per 100g". Preserve "per 50g", "50g with 200ml milk", and "%RDA" as distinct headings. A blank cell stays empty. Do not shift the next number into a gap.
- If a Nutrition Facts table repeats its headers side by side for different nutrient rows, combine the rows under their matching headers. Keep per serving, per container and % Daily Value quantities separate. A bare number under Calories is in kcal. Leave energy with no printed unit or Calories heading null.
- Include the printed number, decimal precision, unit, and any inequality in each cell (e.g. "910 kJ", "6.20 g", "≤17.17 g"). Units or limits printed on the row or table heading apply to that cell. Keep unreadable cells null. Never borrow a number from a neighbouring column.
- Copy Energy and Calories with their printed units. If both units are printed, copy both with the Energy row name repeated. Never convert or calculate either. Distinguish salt from sodium and total sugars from added sugars. Copy the exact printed allergen declaration including Contains and May contain in allergens, or null if unreadable; do not infer a declaration from ingredients.
- Return the explicit weight or volume of one serving (e.g. "42 g"), or null. Do not substitute pack weight. Return panel_box as [left,top,right,bottom] on a 0–1000 scale relative to the uploaded image, or null when uncertain.
- Never silently change values because they "seem healthy" or "seem reasonable".
- Do NOT estimate or guess nutrition numbers.
- If a nutrition value cannot be read confidently, return null.
- If the package has multiple nutrition panels, use the panel that is clearly associated with the product.
- Read all lines of the ingredient list through its final line. Check line wraps and small ingredients between larger ones. Preserve the printed order and only copy visible ingredients.
- For major ingredients, only provide percentage when the percentage is explicitly visible.
- Only provide amount_g_per_serving when it is explicitly stated or can be directly calculated from a visible percentage and serving size.
- Never invent ingredient quantities.
- Product name must be "Unknown product" when it cannot be read with confidence.
- Product category must be a concise broad category supported by the visible package; use "Unknown" when it cannot be determined.
- "package_quantity" must contain only the exact net quantity visibly printed on the package, including its unit. Return null when it cannot be read confidently.
- Never infer pack size from product name, serving size, or prior knowledge.
- Prefer specific categories such as namkeen, curd, paneer or lassi when printed.

Return data matching the supplied JSON schema.
`;

    const imageDataUrl =
      `data:${prepared.changed ? "image/png" : imageFile.mimetype || "image/jpeg"};base64,${imageBuffer.toString("base64")}`;

    const request = {
      model: MODEL_NAME,
      reasoning_effort: "none",
      temperature: 0.2,
      max_completion_tokens: 4096,
      messages: [
        {
          role: "user",
          content: [
            {
              type: "text",
              text: prompt,
            },
            {
              type: "image_url",
              image_url: {
                url: imageDataUrl,
              },
            },
          ],
        },
      ],
      response_format: {
        type: "json_schema",
        json_schema: {
          name: "food_analysis",
          strict: true,
          schema: foodAnalysisSchema,
        },
      },
    };
    const readLabel = async (payload, fallback = false) => {
      const key = fallback ? fallbackKey : apiKey;
      const endpoint = fallback ? "https://api.openai.com/v1/chat/completions" : "https://api.groq.com/openai/v1/chat/completions";
      if (!key || remaining() < 500) return { response: { ok: false, status: 503 }, result: {}, data: null };
      const body = { ...payload };
      if (fallback) {
        body.model = fallbackModel;
        delete body.reasoning_effort;
      }
      try {
        const response = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(Math.min(remaining() || 1, fallback ? 10000 : 13500)),
        });
        const result = await response.json();
        const parsed = response.ok ? cleanJson(result?.choices?.[0]?.message?.content) : null;
        const data = parsed && typeof parsed.is_food_product === "boolean"
          ? { ...parsed, nutrition_raw_transcription: parsed.nutrition ?? null, nutrition: parseRawPanel(parsed.nutrition) } : null;
        return { response, result, data };
      } catch {
        return { response: { ok: false, status: 503 }, result: {}, data: null };
      }
    };
    // Read the geometry locally while the provider transcribes the photo.
    // This pass carries no profile data and never initiates a network call.
    const localRead = !prepared.blank && remaining() > 4500
      ? extractLabelEvidence(imageBuffer, 4000, { fullPhoto: true }) : null;
    let { response, result, data } = await readLabel(request);
    let provider = "groq";
    let nutritionCropUsed = false;
    let label = data?.is_food_product ? analyzeLabelColumns(data, data.nutrition) : null;
    const initialPanel = data?.nutrition;
    const columns = (initialPanel?.columns || []).filter(c => printedBasis(c.heading) !== "percentage");
    const single = columns.length === 1 && ["per_100g", "per_100ml"].includes(printedBasis(columns[0].heading));
    let evidence = (await localRead) || { basis: null, cells: {} };
    let evidenceCrop = null;
    // Small wrapper text may still need the original high-resolution crop.
    // Never use flattened paragraph text to check a multi-column table.
    if (single && data.is_food_product && !prepared.blank && remaining() > 4500 &&
        evidence.layout !== "table" && Object.keys(evidence.cells).length < 3) {
      evidenceCrop = await cropNutritionPanel(imageBuffer, initialPanel.panel_box);
      if (evidenceCrop || !Object.keys(evidence.cells).length) {
        const closeUp = await extractLabelEvidence(
          evidenceCrop ? Buffer.from(evidenceCrop.split(",")[1], "base64") : imageBuffer,
          Math.min(4000, Math.max(1, remaining() - 2000)),
        );
        if (Object.keys(closeUp.cells).length) evidence = closeUp;
      }
    }
    const crossCheck = inspectEvidence(initialPanel, evidence);
    const massConflict = macroMassConflict(label?.nutrition);
    let retryPanel = null;
    const formatError = response.status === 400 && (result?.error?.code === "json_validate_failed" ||
      /failed to generate json/i.test(result?.error?.message || ""));
    if (formatError || (response.ok && !data) || label?.nutrition_validation.status === "needs_verification" || (!response.ok && fallbackKey && fallbackModel) || crossCheck.conflicts.length > 0 || massConflict || (data?.is_food_product && !label?.nutrition_score?.grade && label?.nutrition_score?.status !== "not_applicable")) {
      // A second, smaller request reads the nutrition table in isolation. Keep the
      // original analysis if the second transcription also needs verification.
      const crop = evidenceCrop || await cropNutritionPanel(imageBuffer, data?.nutrition?.panel_box);
      const focusedRequest = {
        ...request,
        temperature: 0,
        messages: [{ role: "user", content: [
          { type: "text", text: `Read only the printed nutrition table. Return is_food_product false for a non-food image. Use the visible product name or "Unknown product" and a simple category such as Snacks, Biscuits or Beverages only when supported.
Combine split headings. Keep the unprepared product separate from any recipe with added milk or water. Skip blank cells and never shift a nearby value into the gap. Re-read the photo and select one printed quantity basis yourself. Prefer a legible per 100 g or per 100 ml column. If only per-serving quantities are usable, choose that column and copy the printed metric serving size. Copy the selected quantity column with its actual heading and a literal text string, preserving the sequence of the printed nutrient names and their numbers. For tables, repeat each printed row name beside only the quantity in this column. Do not map numbers into structured nutrient keys. Also transcribe other legible quantity columns separately, so their values can be cross-checked. Never use %RDA or %DV as a nutrient quantity. On paragraph-style labels, a heading applies to the nutrient amounts following it until the next heading. A serving size printed above a per-100-g paragraph does not change its basis. Copy the printed value and unit for each nutrient, including units supplied by row headings. Never infer or convert values. Use null for unreadable cells and an empty columns array only if no quantity column is legible. Read total sugars and added sugars separately. Re-read each digit rather than estimating from other nutrients.` },
          { type: "image_url", image_url: { url: crop || imageDataUrl } },
        ] }],
        response_format: { type: "json_schema", json_schema: {
          name: "nutrition_transcription", strict: true, schema: transcriptionSchema,
        } },
      };
      let focused = null;
      if (formatError || response.ok) focused = await readLabel(focusedRequest);
      const isUsable = (attempt) => (attempt?.data?.is_food_product === false && !data?.is_food_product) ||
        (attempt?.data?.is_food_product && analyzeLabelColumns(attempt.data, attempt.data.nutrition).nutrition_validation.status === "extracted");
      // If the bounding box omitted the heading or rows, retry the original.
      // Keep the overall retry count bounded: independent fallback takes precedence.
      if (!isUsable(focused) && crop && !(fallbackKey && fallbackModel)) {
        focusedRequest.messages[0].content[1].image_url.url = imageDataUrl;
        const original = await readLabel(focusedRequest);
        if (isUsable(original)) focused = original;
      } else if (crop && isUsable(focused)) {
        nutritionCropUsed = true;
      }
      if (!isUsable(focused) && fallbackKey && fallbackModel) {
        // A provider outage leaves no ingredient or allergen transcript.
        // Request the whole label in that case, not just its nutrition table.
        const alternative = await readLabel(data ? focusedRequest : request, true);
        if (isUsable(alternative) || (!data && alternative.data)) {
          focused = alternative;
          provider = "openai";
          nutritionCropUsed = Boolean(data && crop);
        }
      }
      const recovered = focused?.data;
      retryPanel = recovered?.is_food_product ? recovered.nutrition : null;
      if (recovered && !data) {
        ({ response, result } = focused);
        data = { ingredients: [], major_ingredients: [], harmful_ingredients: [], ingredient_explanations: [],
          package_quantity: null, summary: "", user_specific_summary: "", ...recovered };
        label = data.is_food_product ? analyzeLabelColumns(data, data.nutrition) : null;
      } else if (data && recovered?.is_food_product) {
        const candidate = { ...data, nutrition: { ...recovered.nutrition, panel_box: data.nutrition?.panel_box ?? recovered.nutrition?.panel_box ?? null } };
        if (!candidate.product_category || candidate.product_category === "Unknown") candidate.product_category = recovered.product_category;
        const checked = analyzeLabelRetry(candidate, candidate.nutrition, label);
        const known = result => Object.values(result?.nutrition || {}).filter(Number.isFinite).length;
        const improves = checked.nutrition_validation.status === "extracted" &&
          (!label || label.nutrition_validation.status !== "extracted" ||
           (!label.nutrition_score.grade && (checked.nutrition_score.grade || known(checked) > known(label))) ||
           (massConflict && !macroMassConflict(checked.nutrition) && known(checked) >= known(label)));
        if (improves ||
            (!data.nutrition?.columns?.length && candidate.nutrition?.columns?.length)) {
          data = { ...candidate, nutrition_raw_transcription: recovered.nutrition_raw_transcription };
          label = checked;
        }
      }
    }

    if (!response.ok) {
      console.error("Image provider rejected the request:", response.status, result?.error?.code);

      const groqMessage =
        result?.error?.message ||
        "Groq image analysis request failed.";

      if (response.status === 429) {
        return res.status(429).json({
          success: false,
          error:
            "Groq API rate limit has been reached. Please try again later.",
        });
      }

      return res.status(502).json({
        success: false,
        error: groqMessage,
      });
    }

    if (!data) {
      return res.status(502).json({
        success: false,
        error:
          "Qwen returned an invalid response. Please try again.",
      });
    }

    if (data.is_food_product === false) {
      return res.status(422).json({
        success: false,
        error:
          "This does not appear to be a food or beverage product. Please upload a clear photo of the food package, ingredients list, or Nutrition Facts label.",
        code: "NOT_A_FOOD_PRODUCT",
      });
    }

    // Check the panel actually used. A replacement transcript cannot inherit
    // confirmations from a different panel or confirm its own mistakes.
    const reconciliation = crossCheck.conflicts.length
      ? reconcileEvidence(initialPanel, retryPanel, evidence)
      : reconcileEvidence(data.nutrition, null, evidence);
    if (reconciliation.conflicts.length) {
      // Preserve the original extraction except where an independent reading
      // confirms the targeted retry; unresolved values stay unknown.
      label = crossCheck.conflicts.length
        ? analyzeLabelColumns(data, reconciliation.panel)
        : analyzeLabelRetry(data, reconciliation.panel, label);
    }
    if (macroMassConflict(label?.nutrition)) {
      // The sum of disjoint macronutrients cannot plausibly exceed 100 g.
      // Never guess which two values were swapped. Preserve raw evidence and
      // let the deterministic scorer work with unknown disputed inputs.
      const safePanel = { ...label.nutrition_panel, columns: label.nutrition_panel.columns.map(c => ({
        ...c, total_fat_g:null, carbohydrates_g:null, protein_g:null,
      })) };
      label = analyzeLabelColumns(data,safePanel);
      label.nutrition_validation.message = "Macronutrient amounts conflict with a 100 g basis; fat, carbohydrate and protein were excluded.";
      data.nutrition_mass_conflict = true;
    }
    Object.assign(data, label);
    // Ignore free-form nutrition and personal claims even if the model
    // disregards its prompt. Display explanations from scored quantities.
    data.summary = "";
    data.user_specific_summary = "";
    for (const key of label.nutrition_validation.disputed_fields || []) {
      reconciliation.confidence[key] = "disputed";
      reconciliation.unresolved.push(key);
    }
    data.nutrition_confidence = Object.fromEntries(Object.entries(reconciliation.confidence).map(([key,value]) => [key, data.nutrition_mass_conflict && ["total_fat_g","carbohydrates_g","protein_g"].includes(key) ? "disputed" : label.nutrition[key] == null ? (value === "disputed" ? value : "unknown") : value]));
    const confirmed = Object.keys(data.nutrition_confidence)
      .filter(key => data.nutrition_confidence[key] === "cross_checked");
    data.nutrition_crosscheck = {
      checked: reconciliation.conflicts.length > 0 || confirmed.length > 0,
      confirmed_fields: confirmed,
      corrected_fields: reconciliation.resolved.filter(key => confirmed.includes(key)),
      disputed_fields: [...new Set([...reconciliation.unresolved, ...(data.nutrition_mass_conflict ? ["total_fat_g","carbohydrates_g","protein_g"] : [])])],
      preprocessed: prepared.changed,
    };
    data.catalogue_check = !prepared.blank && remaining() > 750
      ? await checkPhotoIngredients(originalBuffer,data) : null;
    data.transcription_provider = provider;
    data.nutrition_crop_used = nutritionCropUsed;
    data.ingredients_source =
      Array.isArray(data.ingredients) && data.ingredients.length
        ? "package_scan"
        : "unavailable";
    data.data_sources = {
      ingredients: data.ingredients_source,
      nutrition: data.nutrition_source,
      quantity: data.package_quantity ? "package_scan" : "unavailable",
      web: null,
    };
    data.product_quantity = data.package_quantity || null;
    data.pack_size_verified = Boolean(data.package_quantity);
    data.verification_required = data.nutrition_validation?.status === "needs_verification";

    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    console.error("Image analysis error:", error);

    const message =
      error?.message || "";
    if (error?.httpCode === 413 || error?.code === 1009 || error?.code === 1016) return res.status(413).json({ success: false, error: "Photo is too large. Crop to the nutrition label and retry." });

    if (/429|quota|rate limit/i.test(message)) {
      return res.status(429).json({
        success: false,
        error:
          "Groq API rate limit has been reached. Please try again later.",
      });
    }

    return res.status(500).json({
      success: false,
      error:
        "Unable to analyze the image right now. Please try again.",
    });
  } finally {
    if (imagePath) {
      try { await (await import("node:fs/promises")).unlink(imagePath); }
      catch { /* Formidable may already have removed the file. */ }
    }
  }
}
