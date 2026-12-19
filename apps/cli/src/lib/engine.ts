import { Specly } from "@specly/core";
import { parseHeaders, parseTimeout, type SharedFlags } from "./options";

/**
 * The CLI runs on the developer's machine, so - unlike the hosted API - it may
 * reach localhost and private networks. `--strict-network` restores the
 * SSRF-safe behaviour (useful in shared CI runners).
 */
export function createEngine(flags: SharedFlags): Specly {
  return new Specly({
    network: {
      allowPrivateNetworks: !flags.strictNetwork,
      headers: parseHeaders(flags.header),
      timeoutMs: parseTimeout(flags.timeout),
    },
    allowFileSources: true,
  });
}
