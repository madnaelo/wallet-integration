import { ZERO_X_SWAP_CHAIN_IDS } from "@/lib/chains";
import { envPublic } from "@/lib/envPublic";
import policy from "../../config/provider-commercial-policy.json";

export const UNAVAILABLE_SWAP_ROUTE =
  "Swaps are currently available between supported tokens on the same network through 0x. Cross-network, native Bitcoin and Solana swaps are unavailable.";

// Public capability hints never authorize a provider: the server also validates
// its environment, commercial policy, credentials and the returned fee evidence.
export function isSwapRouteAvailable(fromChainId: number, toChainId: number): boolean {
  if (envPublic.DISALLOW_MAINNET) return fromChainId === toChainId && fromChainId === 11155111;
  return policy.providers["0x"].routing === "enabled"
    && policy.providers["0x"].monetization === "confirmed"
    && fromChainId === toChainId
    && ZERO_X_SWAP_CHAIN_IDS.includes(fromChainId);
}
