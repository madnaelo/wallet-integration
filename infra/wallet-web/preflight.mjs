import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const build = JSON.parse(readFileSync("build.json", "utf8"));
const env = process.env;
assert.equal(env.WALLET_OCI_RUNTIME, "production");
assert.equal(build.NEXT_PUBLIC_SITE_URL, "https://getswapradar.xyz");
assert.equal(build.BACKEND_PROXY_TARGET, "https://wallet-api.84-235-254-97.sslip.io");
assert.equal(build.NEXT_PUBLIC_BACKEND_BASE_URL, "/backend");
assert.equal(build.NEXT_PUBLIC_DISALLOW_MAINNET, "false");
assert.equal(build.NEXT_PUBLIC_ALLOWED_CHAIN_IDS, "all");
for (const [key, value] of Object.entries(build)) {
  if (key === "NEXT_PUBLIC_APP_VERSION" || key === "NEXT_PUBLIC_COMMIT_TIMESTAMP") continue;
  if (!value || env[key] !== value) throw new Error("Build/runtime mismatch: " + key);
}
assert.equal(env.SWAP_PROVIDERS, "0x");
assert.equal(env.MONETIZED_SWAP_PROVIDERS, "0x");
assert.equal(env.RATE_LIMIT_REDIS_PREFIX, "wallet-prod");
assert.equal(env.RATE_LIMIT_WINDOW_MS, "60000");
assert.equal(env.RATE_LIMIT_MAX, "30");
assert.equal(env.CORS_ALLOW_ORIGINS, build.NEXT_PUBLIC_SITE_URL);
assert.equal(env.PLATFORM_FEE_BPS, "20");
if (env.FEE_RECIPIENT_ADDRESS !== "0x18a5bAABfD3a5a7f6ca30B74b6A60fFe5454454D") throw new Error("Unreviewed fee recipient");
await import(pathToFileURL(resolve("next.config.mjs")).href);
