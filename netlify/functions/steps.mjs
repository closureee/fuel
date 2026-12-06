import { getStore } from "@netlify/blobs";
import { authed, pinConfigured, NOPIN } from "./_auth.mjs";
const text = (t, status = 200) => new Response(t, { status, headers: { "content-type": "text/plain" } });
const num = (v) => { const m = String(v ?? "").replace(/,/g, "").match(/\d+(\.\d+)?/); return m ? Math.round(+m[0]) : NaN; };
// Accepts:  ?date=YYYY-MM-DD&steps=N   (one day)
//      or   days = "YYYY-MM-DD 8123\nYYYY-MM-DD 10234" (many days; any separator between date and number;
//           one day per line, or separated by ; or |) as a query param, form field, JSON field or raw body.
function parseDays(raw) {
  const out = [];
  String(raw || "").split(/[\n\r;|]+/).forEach((line) => {
    const m = line.match(/(\d{4}-\d{2}-\d{2})(.*)/);
    if (m) out.push([m[1], num(m[2])]);
  });
  return out;
}
export default async (req) => {
  if (!pinConfigured()) return text(NOPIN, 500);
  if (!authed(req)) return text("Wrong PIN", 401);
  const q = new URL(req.url).searchParams;
  let pairs = [];
  if (q.get("date")) pairs.push([q.get("date"), num(q.get("steps"))]);
  let daysRaw = q.get("days") || "";
  if (req.method === "POST") {
    const ct = req.headers.get("content-type") || "";
    try {
      if (ct.includes("json")) { const j = await req.json(); daysRaw += "\n" + (j.days ?? "") ; if (j.date) pairs.push([j.date, num(j.steps)]); }
      else if (ct.includes("form")) { const f = await req.formData(); daysRaw += "\n" + (f.get("days") || ""); if (f.get("date")) pairs.push([f.get("date"), num(f.get("steps"))]); }
      else daysRaw += "\n" + (await req.text());
    } catch (e) {}
  }
  const multi = parseDays(daysRaw);
  // "in the last 7 days" starts partway through the oldest day, so its total is incomplete: skip it.
  if (multi.length >= 3) { const oldest = multi.map((p) => p[0]).sort()[0]; pairs = pairs.concat(multi.filter((p) => p[0] !== oldest)); }
  else pairs = pairs.concat(multi);
  const now = Date.now(), maxDate = new Date(now + 36 * 3600e3).toISOString().slice(0, 10), minDate = new Date(now - 400 * 864e5).toISOString().slice(0, 10);
  pairs = pairs.filter(([d, n]) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= maxDate && d >= minDate && n >= 0 && n <= 200000);
  if (!pairs.length) return text("No valid days found. Send date=YYYY-MM-DD&steps=N, or days with one 'YYYY-MM-DD steps' per line.", 400);
  try {
    const store = getStore("fuel");
    const steps = (await store.get("steps", { type: "json" })) || {};
    pairs.forEach(([d, n]) => (steps[d] = { n, t: now }));
    const out = {};
    Object.keys(steps).sort().slice(-400).forEach((k) => (out[k] = steps[k]));
    await store.setJSON("steps", out);
    const fmt = pairs.sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([d, n]) => `${d}: ${n.toLocaleString("en-US")}`);
    return text(`Synced ${pairs.length} day${pairs.length > 1 ? "s" : ""} ✓\n` + fmt.join("\n"));
  } catch (e) {
    return text("Error: " + String((e && e.message) || e), 500);
  }
};
