import { authed, json, pinConfigured, NOPIN } from "./_auth.mjs";
const TEXT_MODEL = () => process.env.GROQ_MODEL || "openai/gpt-oss-120b";
const VISION_MODEL = () => process.env.GROQ_VISION_MODEL || "qwen/qwen3.6-27b";
function parse(t) {
  t = String(t || "").replace(/<think>[\s\S]*?<\/think>/g, "");
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a < 0 || b < a) throw new Error("AI gave an unreadable answer. Try again.");
  return JSON.parse(t.slice(a, b + 1));
}
export default async (req) => {
  if (!pinConfigured()) return json({ error: NOPIN }, 500);
  if (!authed(req)) return json({}, 401);
  const key = process.env.GROQ_API_KEY;
  if (req.method === "GET") return json({ on: !!key });
  if (!key) return json({ error: "AI is not set up. Add GROQ_API_KEY in Netlify, then redeploy." }, 501);
  try {
    const { mode, text, serving, image } = await req.json();
    let model, content;
    if (mode === "photo") {
      if (!image) return json({ error: "No photo" }, 400);
      model = VISION_MODEL();
      content = [
        { type: "text", text: 'Identify each distinct food or drink in this photo. Estimate the portion shown and its calories. Return ONLY JSON: {"items":[{"name":string,"serving":string,"cal":number,"p":number,"c":number,"f":number}],"note":string}. p, c, f are grams for the portion shown. Use typical nutrition values. In note, mention anything uncertain such as hidden oil, sauce, or hard-to-judge size. If there is no food, return {"items":[],"note":"No food found"}.' },
        { type: "image_url", image_url: { url: "data:image/jpeg;base64," + image } },
      ];
    } else {
      const name = String(text || "").slice(0, 200).trim();
      if (!name) return json({ error: "Type a food name first" }, 400);
      model = TEXT_MODEL();
      content = `Estimate nutrition for exactly ONE serving of this food: "${name}". Serving: "${String(serving || "").slice(0, 100) || "one typical serving"}". If it is a restaurant or branded item, use its typical published values. Return ONLY JSON: {"name":string,"serving":string,"cal":number,"p":number,"c":number,"f":number,"confidence":"low"|"medium"|"high"}. p, c, f are grams. serving describes the serving size you assumed.`;
    }
    const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: "Bearer " + key, "content-type": "application/json" },
      body: JSON.stringify({ model, messages: [{ role: "user", content }], temperature: 0.2, max_completion_tokens: 2000 }),
      signal: AbortSignal.timeout(9000),
    });
    const j = await r.json().catch(() => ({}));
    if (r.status === 429) return json({ error: "Free AI limit reached for now. Wait a bit, or enter it by hand." }, 429);
    if (!r.ok) return json({ error: "AI error: " + ((j.error && j.error.message) || r.status) }, 502);
    return json(parse(j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content));
  } catch (e) {
    const m = String((e && e.message) || e);
    return json({ error: /abort|timeout/i.test(m) ? "AI took too long. Try again." : m }, 500);
  }
};
