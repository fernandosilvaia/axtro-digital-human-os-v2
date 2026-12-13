import { createServerClient } from "@supabase/ssr";
import { MARY_CALENDAR_PATH, MARY_TEST_PATH, readMarySlot } from "../closers/mary-calendar.ts";
import { NextResponse, type NextRequest } from "next/server";

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          for (const { name, value } of cookiesToSet) {
            request.cookies.set(name, value);
          }
          response = NextResponse.next({ request });
          for (const { name, value, options } of cookiesToSet) {
            response.cookies.set(name, value, options);
          }
        },
      },
    },
  );

  const { data: { user } } = await supabase.auth.getUser();

  const isAuthRoute = request.nextUrl.pathname === "/"
    || request.nextUrl.pathname === "/demo"
    || request.nextUrl.pathname.startsWith("/demo/")
    || request.nextUrl.pathname.startsWith("/login")
    || request.nextUrl.pathname.startsWith("/signup")
    || request.nextUrl.pathname.startsWith("/recuperar-senha")
    || request.nextUrl.pathname.startsWith("/auth");

  if (!user && !isAuthRoute) {
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.searchParams.delete("mary_test");
    if (request.nextUrl.pathname === MARY_TEST_PATH) {
      redirectUrl.search = "?mary_test=1";
    } else if (request.nextUrl.pathname === MARY_CALENDAR_PATH) {
      const pairs = Array.from(request.nextUrl.searchParams.entries());
      const slot = pairs.length === 2 ? readMarySlot(Object.fromEntries(pairs)) : null;
      redirectUrl.search = "";
      if (slot) redirectUrl.searchParams.set("mary_slot", slot.starts_at);
    }
    redirectUrl.pathname = "/login";
    return NextResponse.redirect(redirectUrl);
  }

  return response;
}
