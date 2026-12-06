# Fuel
Personal calorie, activity, steps and water tracker. Hosted on Cloudflare Workers (static assets + worker.js), deployed from GitHub with `npx wrangler deploy`.

- Static app: `public/` (build output directory). No build command.
- Server: Cloudflare Pages Functions in `functions/api/` (shared code in `lib/`).
- Storage: Workers KV, bound to the project as `FUEL`.
- Variables: `APP_PIN` (required), `GEMINI_API_KEY` (optional AI), `GROQ_API_KEY` (optional AI).
- Steps sync: POST `/api/steps?pin=PIN` with form field `days` = one "YYYY-MM-DD steps" per line.
