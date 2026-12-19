import ipaddr from "ipaddr.js";

/**
 * Address ranges that must never be reached from a server that fetches
 * user-supplied URLs (SSRF protection).
 *
 * ipaddr.js classifies addresses into named ranges; everything except
 * `unicast` is blocked. IPv4-mapped / translated IPv6 addresses are unwrapped
 * and checked as IPv4.
 */
const BLOCKED_HOSTNAMES = [
  /^localhost$/i,
  /\.localhost$/i,
  /^metadata$/i,
  /^metadata\.google\.internal$/i,
  /^metadata\.goog$/i,
  /^instance-data(\.ec2\.internal)?$/i,
  /\.internal$/i,
  /\.local$/i,
];

/** Explicit cloud metadata addresses (most are also covered by range checks). */
const METADATA_ADDRESSES = new Set(["169.254.169.254", "169.254.170.2", "100.100.100.200", "fd00:ec2::254", "192.0.0.192"]);

export function isBlockedHostname(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  return BLOCKED_HOSTNAMES.some((pattern) => pattern.test(host));
}

export function isIpLiteral(hostname: string): boolean {
  return ipaddr.isValid(hostname.replace(/^\[|\]$/g, ""));
}

/** Returns the reason an IP address is blocked, or `null` if it is a public unicast address. */
export function blockedAddressReason(address: string): string | null {
  const raw = address.replace(/^\[|\]$/g, "");
  if (!ipaddr.isValid(raw)) return "invalid address";
  if (METADATA_ADDRESSES.has(raw.toLowerCase())) return "cloud metadata endpoint";

  let parsed = ipaddr.parse(raw);
  if (parsed.kind() === "ipv6") {
    const v6 = parsed as ipaddr.IPv6;
    if (v6.isIPv4MappedAddress()) {
      parsed = v6.toIPv4Address();
    } else {
      const range = v6.range();
      // NAT64 / 6to4 / Teredo can tunnel to arbitrary IPv4 targets.
      if (range === "rfc6052" || range === "6to4" || range === "teredo" || range === "rfc6145") {
        return `tunnelled IPv6 address (${range})`;
      }
    }
  }

  const range = parsed.range();
  if (range !== "unicast") return `${range} address`;
  if (METADATA_ADDRESSES.has(parsed.toString())) return "cloud metadata endpoint";
  return null;
}
