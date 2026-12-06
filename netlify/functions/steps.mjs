import { getStore } from "@netlify/blobs";
import { authed, pinConfigured, NOPIN } from "./_auth.mjs";
const text = (t, status = 200) => new Response(t, { status, headers: { "content-type": "text/plain" } });
export default async (req) => {
  if (!pinConfigured()) return text(NOPIN, 500);
  if (!authed(req)) return text("Wrong PIN", 401);
  const q = new URL(req.url).searchParams;
  const date = q.get("date") || "";
  const n = Math.round(Number(String(q.get("steps") || "").replace(/[^0-9.]/g, "")));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !(n >= 0) || n > 200000) return text("Bad date or steps", 400);
  try {
    const store = getStore("fuel");
    const steps = (await store.get("steps", { type: "json" })) || {};
    steps[date] = { n, t: Date.now() };
    const keep = Object.keys(steps).sort().slice(-400);
    const out = {};
    keep.forEach((k) => (out[k] = steps[k]));
    await store.setJSON("steps", out);
    return text(`Saved ${n} steps for ${date}`);
  } catch (e) {
    return text("Error: " + String((e && e.message) || e), 500);
  }
};
