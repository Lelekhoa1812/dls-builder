import { NextResponse, type NextRequest } from "next/server";
import { GATE_COOKIE, gateEnabled, validToken } from "@/lib/server/gate";

export function proxy(req: NextRequest) {
  if (!gateEnabled() || validToken(req.cookies.get(GATE_COOKIE)?.value)) return NextResponse.next();
  const { pathname, search } = req.nextUrl;
  if (pathname === "/gate" || pathname === "/api/gate" || pathname === "/api/gate/reset") return NextResponse.next();
  if (pathname.startsWith("/api/")) return Response.json({ error: "Enter the passcode first." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  // Behind a tunnel the server's own address is local, so the redirect is built from the address the visitor used.
  const base = `${req.headers.get("x-forwarded-proto") ?? req.nextUrl.protocol.slice(0, -1)}://${req.headers.get("host") ?? req.nextUrl.host}`;
  return NextResponse.redirect(new URL(`/gate?next=${encodeURIComponent(pathname + search)}`, base));
}

// Build files and card images are public: the image optimiser fetches the images itself, without a cookie.
export const config = { matcher: ["/((?!_next/static|_next/image|api/photo|api/crest|favicon.ico|icon.svg|apple-icon.png|manifest.webmanifest).*)"] };
