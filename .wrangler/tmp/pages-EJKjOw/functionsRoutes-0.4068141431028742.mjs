import { onRequest as __api_ai_js_onRequest } from "/home/claude/fuel/functions/api/ai.js"
import { onRequest as __api_data_js_onRequest } from "/home/claude/fuel/functions/api/data.js"
import { onRequest as __api_food_js_onRequest } from "/home/claude/fuel/functions/api/food.js"
import { onRequest as __api_migrate_js_onRequest } from "/home/claude/fuel/functions/api/migrate.js"
import { onRequest as __api_steps_js_onRequest } from "/home/claude/fuel/functions/api/steps.js"

export const routes = [
    {
      routePath: "/api/ai",
      mountPath: "/api",
      method: "",
      middlewares: [],
      modules: [__api_ai_js_onRequest],
    },
  {
      routePath: "/api/data",
      mountPath: "/api",
      method: "",
      middlewares: [],
      modules: [__api_data_js_onRequest],
    },
  {
      routePath: "/api/food",
      mountPath: "/api",
      method: "",
      middlewares: [],
      modules: [__api_food_js_onRequest],
    },
  {
      routePath: "/api/migrate",
      mountPath: "/api",
      method: "",
      middlewares: [],
      modules: [__api_migrate_js_onRequest],
    },
  {
      routePath: "/api/steps",
      mountPath: "/api",
      method: "",
      middlewares: [],
      modules: [__api_steps_js_onRequest],
    },
  ]