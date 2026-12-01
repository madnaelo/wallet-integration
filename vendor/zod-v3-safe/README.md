# Zod 3 collection-bound backport

This is a local security-maintained copy, not an upstream patched release.
Source: the `v3/` runtime/types and MIT license from the locked npm package
`zod@3.25.76`, https://registry.npmjs.org/zod/-/zod-3.25.76.tgz.
Original integrity: `sha512-gzUt/qt81nXsFGKIFcC3YnfEAx5NkunCfnDlvuBSSFS02bcXu4Lmea0AFIUwbLWxWPx3d9p8S5QoaujKcNQxcQ==`.

Reason: GHSA-mrhx-c7xc-m3w5 / CVE-2023-54404. The official fix
https://github.com/colinhacks/zod/commit/a0ebf97 checks upper collection
bounds before traversing elements. Upstream publishes the fix in Zod 4.6.6;
our Reown and Coinbase dependencies require the incompatible Zod 3 API.

Runtime changes to upstream `v3/types.js` and `v3/types.cjs` only:
- Oversized `.array().max()` and `.array().length()` return INVALID after
  reporting the size issue, before any child validation or async allocation.
- Oversized `.set().max()` / `.set().size()` do the same.
- In-range inputs and lower-bound errors retain Zod 3 semantics.
- Zod 3 maps have no size-bound API; no new API or arbitrary global cap is added.

Upstream ESLint suppression comments (for unavailable upstream plugins) are
removed from `types`, `ZodError` and `helpers/util` in both formats, so the local
lint gate can check the vendored JavaScript without disabling any project rule.

Unconstrained schemas still require application-level payload bounds, just as
with the upstream fix. This is not a claim that arbitrary schemas are DoS-proof.
The v4 runtime is deliberately not shipped or exported. Do not use this copy
for a dependency requiring Zod 4. No install hooks, downloads or executables.

Regression coverage: `src/lib/zodCompatibility.test.ts` verifies bounded
collections before element traversal, async behavior, both module formats,
single-argument `record`, discriminated unions and SDK schema imports.
Remove this copy when supported wallet SDKs adopt a patched upstream version;
re-run compatibility, dependency, browser and production build checks then.
Keep the source package identity and advisory in review/SBOM records rather
than representing this fork as an upstream release or an audit exemption.
