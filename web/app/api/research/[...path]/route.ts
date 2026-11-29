// API proxy: forwards /api/research/<endpoint> to the Python FastAPI service (MARKET_EVENTS_API_URL,
// default http://127.0.0.1:8000/api/<endpoint>). The public deployment exposes only reads and screening.
import { NextRequest } from "next/server";
import { acceptsLocalOrigin } from "../../../_lib/request-origin";
import { LIVE_SCOPE } from "../../../_components/routes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const reads = new Set(["health", "status", "workspace", "comparisons", "global-news"]);
const writes = new Set([
  "import", "analyse", "outcomes", "analyse-news",
]);

async function proxy(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  const [action, identifier] = path;
  const isRead = request.method === "GET";
  const computes = (path.length === 1 && action === "price-outlook") ||
    (path.length === 2 && action === "investment" && identifier === "screen");
  const publicSite = Boolean(process.env.VERCEL);
  if (publicSite && !isRead && !computes) {
    return Response.json({ detail: "The public Research Desk is read-only." }, { status: 403 });
  }
  const allowed = path.length === 1
    ? (isRead ? reads.has(action) : computes || writes.has(action))
    : path.length === 2 && Boolean(identifier) && (
      (isRead && action === "case") ||
      (!isRead && action === "explain") ||
      (!isRead && computes) ||
      (!isRead && action === "sync" && identifier === "live")
    );
  if (!allowed) return Response.json({ detail: "Unknown research endpoint" }, { status: 404 });
  if (!isRead && !acceptsLocalOrigin(request.headers.get("origin"), request.headers.get("host"), request.nextUrl.protocol, request.nextUrl.port, publicSite)) {
    return Response.json({ detail: "Cross-origin mutation refused" }, { status: 403 });
  }
  const target = new URL(`/api/${path.map(encodeURIComponent).join("/")}`,
    process.env.MARKET_EVENTS_API_URL || "http://127.0.0.1:8000");
  if (action !== "global-news" && action !== "health" && action !== "status") {
    target.search = new URLSearchParams(LIVE_SCOPE).toString();
  }
  try {
    const upstream = await fetch(target, {
      method: request.method,
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: isRead ? undefined : await request.text(),
      cache: "no-store",
      signal: AbortSignal.timeout(180_000),
    });
    return new Response(upstream.body, {
      status: upstream.status,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  } catch {
    return Response.json({ detail: "Python API is unavailable. Start both services with npm run dev from the project root." }, { status: 503 });
  }
}

export const GET = proxy;
export const POST = proxy;

function rejectMutation() {
  return Response.json({ detail: "Unsupported research method" }, { status: process.env.VERCEL ? 403 : 405 });
}

export const PUT = rejectMutation;
export const PATCH = rejectMutation;
export const DELETE = rejectMutation;
