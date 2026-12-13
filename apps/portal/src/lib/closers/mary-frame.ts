export const MARY_FRAME_PATH = "/billion/mary/sala";
export const MARY_FRAME_HEADER = "x-axtro-mary-frame";

// Separate server-only Supabase storage. Never relax the portal's own cookies
// or let a signed-in browser silently lend its first-party session to a frame.
export const MARY_FRAME_COOKIE = {
  name: "__Secure-mary-room",
  path: MARY_FRAME_PATH,
  sameSite: "none",
  httpOnly: true,
  secure: true,
  partitioned: true,
} as const;

// Supabase SSR replaces maxAge after merging cookieOptions. Enforce the
// shorter lifetime at the final writer, keeping chunk removals immediate.
export function roomCookieOptions(options: { maxAge?: number | undefined }) {
  const { name: _name, ...attributes } = MARY_FRAME_COOKIE;
  return { ...attributes, maxAge: Math.min(options.maxAge ?? 1800, 1800) };
}
