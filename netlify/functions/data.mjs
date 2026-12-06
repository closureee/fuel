import { getStore } from "@netlify/blobs";
import { authed, json, pinConfigured, NOPIN } from "./_auth.mjs";
export default async (req) => {
  if (!pinConfigured()) return json({ error: NOPIN }, 500);
  if (!authed(req)) return json({}, 401);
  try {
    const store = getStore("fuel");
    if (req.method === "GET") {
      const main = (await store.get("main", { type: "json" })) || { data: null, updated: 0 };
      const steps = (await store.get("steps", { type: "json" })) || {};
      return json({ data: main.data, updated: main.updated, steps });
    }
    const { data, updated } = await req.json();
    if (!data || typeof data !== "object") return json({ error: "Bad data" }, 400);
    await store.setJSON("main", { data, updated });
    return json({ ok: true });
  } catch (e) {
    return json({ error: String((e && e.message) || e) }, 500);
  }
};
