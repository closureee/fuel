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
async function gemini(key, prompt, image, started, attempt, prefer) {
  let list = await geminiModels(key);
  if (prefer && /^gemini-[\w.-]+$/.test(prefer)) list = [prefer, ...list.filter((m) => m !== prefer)];
  const i = Math.max(0, attempt | 0);
  if (i >= list.length) return json({ error: "Google's free AI is busy right now. Try again in a few minutes, or enter it by hand." }, 503);
  const model = list[i];
  const more = i + 1 < list.length;
  const retry = (why) => more ? json({ retry: true, why: model + ": " + why }) : json({ error: "Google's free AI is busy right now. Try again in a few minutes, or enter it by hand. (" + why + ")" }, 503);
  const parts = [{ text: prompt }];
  if (image) parts.push({ inline_data: { mime_type: "image/jpeg", data: image } });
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
    const { mode, text, serving, image, attempt, prefer } = await req.json();
    let models, content;
    if (mode === "photo") {
      if (!image) return json({ error: "No photo" }, 400);
      models = VISION_MODELS();
      content = [
        { type: "text", text: 'Identify each distinct food or drink in this photo. Estimate the portion shown and its calories. Return ONLY JSON: {"items":[{"name":string,"serving":string,"cal":number,"p":number,"c":number,"f":number}],"note":string}. p, c, f are grams for the portion shown. Use typical nutrition values. In note, mention anything uncertain such as hidden oil, sauce, or hard-to-judge size. If there is no food, return {"items":[],"note":"No food found"}.' },
        { type: "image_url", image_url: { url: "data:image/jpeg;base64," + image } },
      ];
    } else {
      const name = String(text || "").slice(0, 200).trim();
      if (!name) return json({ error: "Type a food name first" }, 400);
      models = TEXT_MODELS();
      content = `Estimate nutrition for exactly ONE serving of this food: "${name}". Serving: "${String(serving || "").slice(0, 100) || "one typical serving"}". If it is a restaurant or branded item, use its typical published values. Return ONLY JSON: {"name":string,"serving":string,"cal":number,"p":number,"c":number,"f":number,"confidence":"low"|"medium"|"high"}. p, c, f are grams. serving describes the serving size you assumed.`;
    }
    const started = Date.now();
    if (gkey) return await gemini(gkey, typeof content === "string" ? content : content[0].text, mode === "photo" ? image : null, started, attempt, prefer);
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
