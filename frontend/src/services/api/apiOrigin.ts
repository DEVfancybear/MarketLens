/** The origin of the configured API, undefined when none (or no web address) is set. */
export function apiOrigin(
  configured: string | undefined = process.env.NEXT_PUBLIC_API_BASE_URL,
): string | undefined {
  try {
    const url = new URL(configured?.trim() ?? "");
    return url.protocol === "https:" || url.protocol === "http:" ? url.origin : undefined;
  } catch {
    return undefined;
  }
}
