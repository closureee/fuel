import { bind } from "../../lib/adapter.js";
import handler from "../../lib/migrate.mjs";
export const onRequest = async ({ request, env }) => {
  bind(env);
  return handler(request);
};
