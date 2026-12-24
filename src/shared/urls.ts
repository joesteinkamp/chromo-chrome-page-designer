export function isLocalUrl(url: string): boolean {
  try { const h = new URL(url).hostname; return h === "localhost" || h === "127.0.0.1" || h === "[::1]" || h.endsWith(".localhost"); }
  catch { return false; }
}
export const originOf = (url: string) => { try { return new URL(url).origin; } catch { return ""; } };
/** Path only. Query strings can carry private data. */
export const pathOf = (url: string) => { try { return new URL(url).pathname; } catch { return "/"; } };
/** localhost, 127.0.0.1 and [::1] on one port are the same local site. */
export function sameSite(a: string, b: string): boolean {
  const norm = (u: string) => originOf(u).replace(/^(https?:\/\/)(127\.0\.0\.1|\[::1\])(?=:|$)/, "$1localhost");
  return norm(a) !== "" && norm(a) === norm(b);
}
