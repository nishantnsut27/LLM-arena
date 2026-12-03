import "dotenv/config";
import { openRouterKeys, OPENROUTER_KEY_NAMES } from "../lib/infrastructure/openrouter-failover";

if (openRouterKeys(process.env).length !== OPENROUTER_KEY_NAMES.length) {
  console.error("Configure five distinct OpenRouter keys in OPENROUTER_API_KEY_1 through OPENROUTER_API_KEY_5.");
  process.exitCode = 1;
} else {
  console.log("Five distinct OpenRouter key slots are configured.");
}
