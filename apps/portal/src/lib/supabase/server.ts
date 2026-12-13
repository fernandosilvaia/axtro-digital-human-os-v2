import { createServerClient } from "@supabase/ssr";
import { cookies, headers } from "next/headers";
import { MARY_FRAME_COOKIE, MARY_FRAME_HEADER, roomCookieOptions } from "../closers/mary-frame.ts";

export async function createClient() {
  const cookieStore = await cookies();
  const frame = (await headers()).get(MARY_FRAME_HEADER) === "1";

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      ...(frame ? { cookieOptions: MARY_FRAME_COOKIE } : {}),
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            for (const { name, value, options } of cookiesToSet) {
              cookieStore.set(name, value, frame ? roomCookieOptions(options) : options);
            }
          } catch {
            // Called from a Server Component render; middleware refreshes the session instead.
          }
        },
      },
    },
  );
}
