/** Lowercase, dash separated, filesystem and URL safe. */
export function slugify(value: string, fallback = "untitled"): string {
  const slug = value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
  return slug || fallback;
}

/**
 * Safe name for a file or folder on Windows, macOS and Linux while keeping it
 * human readable (spaces and capitals are preserved).
 */
export function safeFileName(value: string, fallback = "untitled"): string {
  const cleaned = value
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, " ")
    .replace(/[{}]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/g, "")
    .slice(0, 100)
    .trim();
  if (!cleaned) return fallback;
  // Reserved device names on Windows.
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(cleaned)) return `${cleaned}_`;
  return cleaned;
}

/** Returns a name not present in `taken` (case-insensitive) and records it. */
export function uniqueName(name: string, taken: Set<string>): string {
  let candidate = name;
  let counter = 2;
  while (taken.has(candidate.toLowerCase())) {
    candidate = `${name} (${counter++})`;
  }
  taken.add(candidate.toLowerCase());
  return candidate;
}

/** Converts `getUserById` / `get_user_by_id` into `Get user by id`. */
export function humanize(value: string): string {
  const spaced = value
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .replace(/[_\-.]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!spaced) return value;
  return spaced.charAt(0).toUpperCase() + spaced.slice(1).toLowerCase();
}

const PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /\.localhost$/i,
  /\.local$/i,
  /\.internal$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^169\.254\./,
  /^0\.0\.0\.0$/,
  /^\[?::1\]?$/,
  /^\[?f[cd][0-9a-f]{2}:/i,
  /^\[?fe80:/i,
];

/**
 * Cheap, synchronous check for hostnames that obviously point at a private or
 * local network. Used by the web app to suggest the CLI. The server performs
 * the authoritative check after DNS resolution.
 */
export function looksLikePrivateHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase();
  return PRIVATE_HOST_PATTERNS.some((pattern) => pattern.test(host));
}

export function isHttpUrl(value: string): boolean {
  return /^https?:\/\//i.test(value.trim());
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
