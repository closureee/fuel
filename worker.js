// Cloudflare Worker entry: serves the app from /public (static assets) and the API under /api/*.
import { bind } from "./lib/adapter.js";
import data from "./lib/data.mjs";
import ai from "./lib/ai.mjs";
import food from "./lib/food.mjs";
import steps from "./lib/steps.mjs";
import migrate from "./lib/migrate.mjs";
const routes = { data, ai, food, steps, migrate };
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const m = url.pathname.match(/^\/(?:api|\.netlify\/functions)\/([a-z]+)\/?$/);
    if (m && routes[m[1]]) {
      bind(env);
      return routes[m[1]](request);
    }
    if (env.ASSETS) return env.ASSETS.fetch(request);
    return new Response("Not found", { status: 404 });
  },
};
