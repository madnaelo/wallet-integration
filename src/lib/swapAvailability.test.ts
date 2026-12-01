import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/envPublic", () => ({ envPublic: { DISALLOW_MAINNET: false } }));
import { isSwapRouteAvailable } from "./swapAvailability";
import { ZERO_X_SWAP_CHAIN_IDS } from "./chains";

describe("current swap routing coverage", () => {
  it.each(ZERO_X_SWAP_CHAIN_IDS)("allows same-network 0x swaps on %s", (chain) => {
    expect(isSwapRouteAvailable(chain, chain)).toBe(true);
  });
  it.each([[1, 8453], [1151111081099710, 1], [20000000000001, 1], [9999999, 9999999]])(
    "does not promise unavailable routes %s to %s", (source, destination) => {
      expect(isSwapRouteAvailable(source, destination)).toBe(false);
    }
  );
});
