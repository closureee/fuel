import { authed, json, pinConfigured, NOPIN } from "./auth.js";
const TEXT_MODELS = () => [process.env.GROQ_MODEL, "openai/gpt-oss-120b", "openai/gpt-oss-20b", "llama-3.3-70b-versatile", "llama-3.1-8b-instant"].filter(Boolean);
const VISION_MODELS = () => [process.env.GROQ_VISION_MODEL, "qwen/qwen3.6-27b", "meta-models/muse-spark-open", "meta-llama/llama-4-scout-17b-16e-instruct", "meta-llama/llama-4-maverick-17b-128e-instruct"].filter(Boolean);
const modelProblem = (st, msg) => (st === 400 || st === 404) && /model|decommission|not found|does not exist|not support|image/i.test(msg);
function parse(t) {
  t = String(t || "").replace(/<think>[\s\S]*?<\/think>/g, "");
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a < 0 || b < a) throw new Error("AI gave an unreadable answer. Try again.");
  return JSON.parse(t.slice(a, b + 1));
}
let gemCache = null;
async function geminiModels(key) {
  const env = process.env.GEMINI_MODEL ? [process.env.GEMINI_MODEL] : [];
  const fallback = ["gemini-flash-latest", "gemini-3.8-flash", "gemini-3.7-flash", "gemini-3.6-flash", "gemini-3.5-flash"];
  if (!gemCache) {
    try {
      const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", { headers: { "x-goog-api-key": key }, signal: AbortSignal.timeout(2500) });
      const j = await r.json();
      const ver = (n) => parseFloat((n.match(/gemini-(\d+(?:\.\d+)?)/) || [])[1] || 0);
      gemCache = (j.models || [])
        .filter((m) => (m.supportedGenerationMethods || []).includes("generateContent"))
        .map((m) => m.name.replace(/^models\//, ""))
        .filter((n) => /^gemini-[\d.]+-flash(-lite)?$/.test(n))
        .sort((a, b) => ver(b) - ver(a) || (a.includes("lite") ? -1 : 1));
    } catch (e) { gemCache = []; }
  }
  return [...new Set([...env, ...gemCache.slice(0, 4), ...fallback])].slice(0, 6);
}
async function gemini(key, prompt, images, started, attempt, prefer) {
  let list = await geminiModels(key);
  if (prefer && /^gemini-[\w.-]+$/.test(prefer)) list = [prefer, ...list.filter((m) => m !== prefer)];
  const i = Math.max(0, attempt | 0);
  if (i >= list.length) return json({ error: "Google's free AI is busy right now. Try again in a few minutes, or enter it by hand." }, 503);
  const model = list[i];
  const more = i + 1 < list.length;
  const retry = (why) => more ? json({ retry: true, why: model + ": " + why }) : json({ error: "Google's free AI is busy right now. Try again in a few minutes, or enter it by hand. (" + why + ")" }, 503);
  const parts = [{ text: prompt }];
  for (const im of images || []) parts.push({ inline_data: { mime_type: "image/jpeg", data: im } });
  let r;
  try {
    r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent", {
      method: "POST",
      headers: { "x-goog-api-key": key, "content-type": "application/json" },
      body: JSON.stringify({ contents: [{ role: "user", parts }], generationConfig: { temperature: 0.2, responseMimeType: "application/json" } }),
      signal: AbortSignal.timeout(Math.max(2500, 20000 - (Date.now() - started))),
    });
  } catch (e) { return retry("took too long"); }
  const j = await r.json().catch(() => ({}));
  const msg = (j.error && j.error.message) || String(r.status);
  if ((r.status === 400 && /api key/i.test(msg)) || r.status === 401 || (r.status === 403 && /key|permission/i.test(msg))) return json({ error: "Google says the API key is wrong or not allowed. Re-copy GEMINI_API_KEY into Cloudflare (no spaces), then redeploy. (" + msg + ")" }, 502);
  if (r.status === 429 && !/demand|overload/i.test(msg)) return more ? retry("limit reached") : json({ error: "Free AI limit reached for now. Wait a minute, or enter it by hand." }, 429);
  if (!r.ok) {
    if (r.status >= 500 || r.status === 429 || r.status === 404 || /demand|overload|unavailable|not found|not supported|unsupported/i.test(msg)) return retry(msg);
    return json({ error: "AI error (" + model + ": " + msg + ")" }, 502);
  }
  const text = ((j.candidates || [])[0]?.content?.parts || []).map((p) => p.text || "").join("");
  try { return json({ ...parse(text), model }); } catch (e) { return retry("unreadable answer"); }
}
export default async (req) => {
  if (!pinConfigured()) return json({ error: NOPIN }, 500);
  if (!authed(req)) return json({}, 401);
  const key = (process.env.GROQ_API_KEY || "").trim(), gkey = (process.env.GEMINI_API_KEY || "").trim();
  if (req.method === "GET") return json({ on: !!(key || gkey) });
  if (!key && !gkey) return json({ error: "AI is not set up. Add GEMINI_API_KEY in Cloudflare (Settings, Variables and Secrets), then redeploy." }, 501);
  try {
    const { mode, text, serving, image, images, note, items, attempt, prefer, question, history, context, memory, limit, fit, fitMode } = await req.json();
    let models, content, pics = [];
    if (mode === "photo") {
      pics = (Array.isArray(images) ? images : image ? [image] : []).filter((x) => typeof x === "string" && x.length > 100).slice(0, 6);
      if (!pics.length) return json({ error: "No photo" }, 400);
      models = VISION_MODELS();
      const userNote = String(note || "").slice(0, 500).trim();
      const prev = Array.isArray(items)
        ? items.slice(0, 20).map((i) => ({ name: String((i && i.name) || "").slice(0, 120).trim(), serving: String((i && i.serving) || "").slice(0, 160).trim(), servings: +(i && i.servings) > 0 ? +i.servings : 1 })).filter((i) => i.name)
        : null;
      let p = pics.length > 1
        ? `These ${pics.length} photos all show ONE meal eaten together. Some photos may show the same food from different angles, so count each food only once. `
        : "This photo shows a meal. ";
      if (prev && prev.length) {
        p += "The user reviewed an earlier AI estimate and corrected it. Their list is the truth:\n" + JSON.stringify(prev) + "\n" +
          "Return exactly these foods, one item each, in the same order (you may tidy a name, but keep its meaning). Do not bring back foods the user removed, and do not add new foods unless the user's note asks for it. " +
          'Treat each "serving" text as what they actually ate (for example "no jelly" means leave the jelly out, "half" means half). "servings" is a multiplier they set on that serving text (0.5 = half of it); include it in your numbers. ' +
          "Use the photos to judge sizes and ingredients, then recalculate calories and macros from scratch. ";
      } else {
        p += "Identify each distinct food or drink. Estimate the portion shown and its calories. ";
      }
      if (userNote) p += `The user added this note about what they actually ate; follow it: "${userNote.replace(/"/g, "'")}". `;
      p += 'Return ONLY JSON: {"items":[{"name":string,"serving":string,"cal":number,"p":number,"c":number,"f":number}],"note":string}. "serving" describes the portion the numbers are for. p, c, f are grams for that portion. Use typical nutrition values. In note, briefly mention anything uncertain such as hidden oil, sauce, or hard-to-judge size. If there is no food, return {"items":[],"note":"No food found"}.';
      content = [{ type: "text", text: p }, ...pics.map((im) => ({ type: "image_url", image_url: { url: "data:image/jpeg;base64," + im } }))];
    } else if (mode === "fit") {
      pics = (Array.isArray(images) ? images : image ? [image] : []).filter((x) => typeof x === "string" && x.length > 100).slice(0, 4);
      if (!pics.length) return json({ error: "No photo" }, 400);
      const multi = pics.length > 1 ? "There are " + pics.length + " photos (numbered 0 to " + (pics.length - 1) + " in order) of the SAME food from different angles or distances. Count every food or piece only once, even if it shows up in several photos. Use all photos to judge sizes and amounts. Give ONE item per food for the whole meal, never one item per photo. Say which photo each item is drawn on with \"photo\" (the 0-based photo number), using the photo where that food is clearest; for count items you may instead give box_photos, one photo number per box, when pieces are clearer in different photos. " : "";
      const lim = Math.round(+limit || 0);
      if (!(lim > 0)) return json({ error: "Enter your calorie limit first" }, 400);
      models = VISION_MODELS();
      const userNote = String(note || "").slice(0, 400).trim();
      let p;
      if (fitMode === "slice") {
        p = multi + "The photo shows ONE whole food that the user will cut a portion from (for example a pan of baked macaroni, a cake, a pie, a loaf of bread or a lasagna). " +
          "Estimate the calories of the WHOLE item as shown, using typical recipes and the visible size (use any plate, utensil or hand in the photo for scale). Be realistic; rich baked dishes are calorie-dense. " +
          "Locate the item: give box_2d as [ymin, xmin, ymax, xmax] normalised 0-1000 around the food itself (inside any dish or pan, not the dish rim). " +
          "shape is \"rect\" for square/rectangular pans or slabs, \"round\" for round cakes, pies or pizzas cut in wedges, \"loaf\" for loaves, logs or rolls cut in crosswise slices. " +
          "dims_in is the approximate visible size of the food in inches: [width, height] as seen in the photo (for round, [diameter, diameter]; for a loaf, [length, width]). " +
          (userNote ? `The user says: "${userNote.replace(/"/g, "'")}". ` : "") +
          'Return ONLY JSON: {"name":string,"whole_kcal":number,"p":number,"c":number,"f":number,"shape":"rect"|"round"|"loaf","photo":number,"box_2d":[number,number,number,number],"dims_in":[number,number],"size_note":string,"note":string}. p, c, f are grams for the whole item. size_note describes the dish size, e.g. "9 x 13 in dish, about 2 in deep". note mentions anything uncertain.';
      } else {
        p = multi + "The photo shows food the user is about to eat. Their calorie limit for this meal is " + lim + " kcal. " +
          "List every distinct food. For foods made of separate countable pieces (cookies, plantain slices, nuggets, wings, dumplings, chips, crackers, slices of bread, pieces of fruit) use kind \"count\": give count (how many pieces you see, including broken halves and bits big enough to pick up, but not loose crumbs), unit (e.g. \"slice\", \"cookie\"), kcal_each = calories of ONE FULL-SIZE piece, exactly one box_2d per piece in boxes (count must equal the number of boxes), and sizes = one number per piece in the same order as boxes, saying how big that piece is compared with a full piece (1 = full, 0.5 = half, 0.2 = small broken bit; can be above 1 for an extra-big piece). Judge every piece by its own visible area and thickness, compared with the other pieces and the container. Broken, bitten or small pieces MUST get smaller sizes. " +
          "For scoopable or shareable foods (rice, pasta, mac and cheese, beans, salad, sauces, mashed foods) use kind \"portion\": give kcal for the whole visible amount and one box in boxes. " +
          "For single items (a drink, a sandwich, a burger, a taco, one chicken thigh) use kind \"whole\": give kcal and one box in boxes. " +
          "Base every number on the actual visible amount, not a standard serving: a small scoop is not a full cup, a thin slice is not a thick one. Boxes are [ymin, xmin, ymax, xmax] normalised 0-1000, drawn tightly around each piece. Use typical nutrition values, include likely cooking oil, butter and sauce, and use any plate, utensil or hand for scale. " +
          "Then suggest what to keep so the kept total is AT OR JUST UNDER " + lim + " kcal (never over), removing as little as possible and preferring to cut calorie-dense, low-protein extras first. keep is: for count, how many pieces to keep (an integer, keeping the pieces that fit best); for portion, the fraction to keep (one of 1, 0.75, 0.5, 0.25, 0); for whole, the fraction to keep (1, 0.75, 0.5, 0.25 or 0, e.g. 0.5 = eat half the burger). Pieces may also be kept in halves (e.g. keep 1.5 cookies). If one piece or item alone is over the limit, keep the part of it that fits instead of nothing. If everything already fits, keep everything. " +
          (userNote ? `The user says: "${userNote.replace(/"/g, "'")}". ` : "") +
          'Return ONLY JSON: {"items":[{"name":string,"kind":"count"|"portion"|"whole","count":number,"unit":string,"kcal_each":number,"sizes":[number],"box_photos":[number],"kcal":number,"p":number,"c":number,"f":number,"photo":number,"boxes":[[number,number,number,number]],"keep":number}],"note":string}. "photo" is the 0-based number of the photo the boxes are drawn on (0 if there is one photo). For count items p, c, f are grams per piece; otherwise grams for the whole visible amount. If there is no food, return {"items":[],"note":"No food found"}.';
      }
      content = [{ type: "text", text: p }, ...pics.map((im) => ({ type: "image_url", image_url: { url: "data:image/jpeg;base64," + im } }))];
    } else if (mode === "chat") {
      const q = String(question || "").slice(0, 1000).trim();
      if (!q) return json({ error: "Type a question first" }, 400);
      pics = (Array.isArray(images) ? images : []).filter((x) => typeof x === "string" && x.length > 100).slice(0, 4);
      models = pics.length ? VISION_MODELS() : TEXT_MODELS();
      const hist = (Array.isArray(history) ? history : []).slice(-10)
        .map((m) => (m && m.r === "u" ? "User: " : "Buddy: ") + String((m && m.t) || "").slice(0, 1500)).join("\n");
      content =
        "You are Fuel Buddy, the friendly assistant inside the user's personal calorie, steps and water tracker app called Fuel. " +
        "Talk like a supportive, upbeat friend: short, clear, warm, a light emoji now and then. Keep most answers under 120 words unless they ask for detail. " +
        "You can answer (1) questions about the user's own logs and progress, using ONLY the app data below, and (2) general questions about nutrition, calories, deficits, maintenance, steps, water, exercise and healthy eating. " +
        "Rules for the user's data: never invent foods, numbers or dates that are not in the data. If something is not logged, say so plainly. Exercise and step calories, maintenance and deficits in the data are estimates; say so when it matters. " +
        "Dates are YYYY-MM-DD; 'today' is the date in the data. Units: show weight in the user's weight unit and water in their water unit from settings. " +
        "Health rules: give general information, not medical advice. Never suggest eating below 1,200 kcal a day (1,500 for men) or losing more than about 1% of body weight a week, and never encourage skipping meals, purging, or extreme restriction. " +
        "If the user seems distressed about food or their body, or describes something that sounds like disordered eating, respond kindly, do not give numbers or plans, and gently suggest talking to a doctor or someone they trust. " +
        "For medical conditions, medications, pregnancy or anything serious, suggest checking with a doctor. " +
        "Formatting: plain sentences; you may use **bold** for key numbers and short '- ' bullet lines. No tables, no headings. " +
        "MEMORY: you have a saved memory of things the user told you about themselves (below). Use it naturally to personalise answers (their likes, dislikes, foods they eat, routines, goals, how they like answers), but only where it actually helps; don't recite it. " +
        "If the user's latest message tells you something durable about themselves that is worth remembering for future chats (a food they like or dislike, an allergy or food they avoid, a usual meal or routine, a goal, a preference for how you answer, their schedule), add it to \"remember\" as a short third-person fact, e.g. \"Loves spicy food\" or \"Usually skips breakfast\". " +
        "Only save things the user said about themselves, never guesses, never numbers already in the app data, never anything about self-harm or disordered eating. Do not repeat facts already in memory. At most 3 new facts. " +
        "If the user asks you to forget something, or says a saved fact is no longer true, put the exact old fact text in \"forget\" (and the corrected fact in \"remember\" if there is one). " +
        (pics.length ? "The user attached " + pics.length + " photo" + (pics.length > 1 ? "s" : "") + " to this message; look at them carefully and use them in your answer (identify foods, judge amounts using utensils, plates or hands for scale). " : "") +
        "FIT MY LIMIT: if a current Fit my limit meal is given below, the user is building that meal to stay within its calorie limit. Help with add-ons and changes (spreads, toppings, sauces, drinks, sides) and answer in practical kitchen measures they can eyeball (teaspoons, tablespoons, a thin or thick layer, how much of the surface to cover, cups, pieces), with the calories. Keep the meal at or under its limit and tell them how much room is left. " +
        "ADD SUGGESTIONS: when you recommend a specific amount of a food for the user to add or eat now (an add-on for the current meal, or something they show in a photo and ask about), put it in \"add\" so the app can show a one-tap log button: {\"name\": string, \"amount\": string (the kitchen measure), \"kcal\": number, \"p\": number, \"c\": number, \"f\": number} (grams for that amount). At most 3. Leave \"add\" empty for general questions. " +
        'Return ONLY JSON: {"reply": string, "remember": string[], "forget": string[], "add": object[]} (use empty arrays when nothing changes).\n\n' +
        (fit ? "CURRENT FIT MY LIMIT MEAL (JSON):\n" + String(fit).slice(0, 6000) + "\n\n" : "") +
        "SAVED MEMORY ABOUT THE USER:\n" + ((Array.isArray(memory) && memory.length) ? memory.slice(0, 80).map((m) => "- " + String(m).slice(0, 200)).join("\n") : "(nothing saved yet)") + "\n\n" +
        "APP DATA (JSON):\n" + String(context || "{}").slice(0, 40000) + "\n\n" +
        (hist ? "CONVERSATION SO FAR:\n" + hist + "\n\n" : "") +
        "User: " + q;
      if (pics.length) content = [{ type: "text", text: content }, ...pics.map((im) => ({ type: "image_url", image_url: { url: "data:image/jpeg;base64," + im } }))];
    } else {
      const name = String(text || "").slice(0, 200).trim();
      if (!name) return json({ error: "Type a food name first" }, 400);
      models = TEXT_MODELS();
      content = `Estimate nutrition for exactly ONE serving of this food: "${name}". Serving: "${String(serving || "").slice(0, 100) || "one typical serving"}". If it is a restaurant or branded item, use its typical published values. Return ONLY JSON: {"name":string,"serving":string,"cal":number,"p":number,"c":number,"f":number,"confidence":"low"|"medium"|"high"}. p, c, f are grams. serving describes the serving size you assumed.`;
    }
    const started = Date.now();
    if (gkey) return await gemini(gkey, typeof content === "string" ? content : content[0].text, pics, started, attempt, prefer);
    let last = "";
    for (const model of models) {
      if (Date.now() - started > 6000) break;
      const body = { model, messages: [{ role: "user", content }], temperature: 0.2, max_completion_tokens: 2000 };
      if (/gpt-oss/.test(model)) body.reasoning_effort = "low";
      const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: "Bearer " + key, "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(Math.max(3000, 20000 - (Date.now() - started))),
      });
      const j = await r.json().catch(() => ({}));
      const msg = (j.error && j.error.message) || String(r.status);
      if (r.status === 401) return json({ error: "Groq says the API key is wrong. Re-copy GROQ_API_KEY into Cloudflare (no spaces), then redeploy." }, 502);
      if (r.status === 429) return json({ error: "Free AI limit reached for now. Wait a bit, or enter it by hand." }, 429);
      if (!r.ok) { last = model + ": " + msg; if (modelProblem(r.status, msg)) continue; return json({ error: "AI error (" + last + ")" }, 502); }
      const text = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
      try { return json(parse(text)); } catch (e) { last = model + ": unreadable answer"; continue; }
    }
    return json({ error: "AI error (" + (last || "no model answered in time") + ")" }, 502);
  } catch (e) {
    const m = String((e && e.message) || e);
    return json({ error: /abort|timeout/i.test(m) ? "AI took too long. Try again." : m }, 500);
  }
};
