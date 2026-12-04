// Proxy API route to avoid CORS issues when calling gigaverse.io from our frontend
import { NextRequest, NextResponse } from "next/server";

const BASE_URL = "https://gigaverse.io";

const ALLOWED_METHODS = new Set(["GET", "POST"]);

// Exact endpoint paths (query string is stripped before matching)
const ALLOWED_EXACT = new Set([
  "/api/user/me",
  "/api/offchain/skills",
  "/api/offchain/static",
  "/api/offchain/recipes/start",
  "/api/roms/player",
  "/api/roms/factory-claim",
  "/api/roms/factory/claim",
  "/api/game/dungeon/state",
  "/api/game/dungeon/today",
  "/api/game/dungeon/action",
  "/api/game/skill/levelup",
  "/api/indexer/gameitems",
  "/api/items/balances",
  "/api/gear/items",
  "/api/gear/repair",
  // What repair sends you to once an instance is out of repairs. Verified on
  // 2026-08-12: GET answers 405 the way /api/gear/repair does, while invented
  // sibling paths answer 404.
  "/api/gear/restore",
  "/api/fishing/cards",
  "/api/fishing/action",
  "/api/fishing/sell",
  "/api/vendor/listings",
  "/api/pets/player",
  "/api/pets/hatchery",
  "/api/pets/feed",
  // Racing reads. /api/racing/pets serves both the authed stable and the
  // public ?ids= lookup; the query string is stripped before matching.
  "/api/racing/pets",
  "/api/racing/races",
]);

// Prefixes for endpoints with a path parameter — every entry ends in "/"
// so "/api/offchain/skills" can never match "/api/offchain/skillsAdmin"
const ALLOWED_PREFIXES = [
  "/api/account/",
  "/api/offchain/player/energy/",
  "/api/offchain/player/activeDungeon/",
  "/api/offchain/skills/progress/",
  "/api/offchain/recipes/player/",
  "/api/indexer/player/gameitems/",
  "/api/gear/instances/",
  "/api/gigajuice/player/",
  "/api/factions/player/",
  "/api/fishing/state/",
  "/api/marketplace/item/listing/item/",
  // The hatchery read takes the player either from the JWT or from a path
  // param depending on the call; both forms are read-only.
  "/api/pets/hatchery/",
];

// Match against the path fetch will request, not the raw string: the URL
// parser resolves "../" and "%2e%2e/" segments, so "/api/account/../../x"
// passes a prefix check on the raw string but fetches "/x". Encoded slashes
// and backslashes are refused because the upstream server may decode them.
function resolveAllowedUrl(endpoint: string): URL | null {
  let url: URL;
  try {
    url = new URL(endpoint, BASE_URL);
  } catch {
    return null;
  }
  if (url.origin !== BASE_URL) return null;
  const path = url.pathname;
  if (/%2f|%5c|\\/i.test(path)) return null;
  if (ALLOWED_EXACT.has(path)) return url;
  return ALLOWED_PREFIXES.some((prefix) => path.startsWith(prefix)) ? url : null;
}

export async function POST(req: NextRequest) {
  try {
    const { endpoint, method = "GET", body } = await req.json();
    const token = req.headers.get("x-giga-token");

    if (!token) {
      return NextResponse.json({ error: "Missing token" }, { status: 401 });
    }

    if (!endpoint || typeof endpoint !== "string" || !endpoint.startsWith("/api/")) {
      return NextResponse.json({ error: "Invalid endpoint" }, { status: 400 });
    }

    if (!ALLOWED_METHODS.has(method)) {
      return NextResponse.json({ error: "Method not allowed" }, { status: 405 });
    }

    const url = resolveAllowedUrl(endpoint);
    if (!url) {
      return NextResponse.json({ error: "Endpoint not allowed" }, { status: 403 });
    }

    const fetchOpts: RequestInit = {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: "*/*",
      },
    };

    if (method === "POST" && body) {
      fetchOpts.body = JSON.stringify(body);
    }

    // Rebuilt from the constant origin, so the host is fixed by construction.
    const res = await fetch(`${BASE_URL}/${url.pathname.slice(1)}${url.search}`, fetchOpts);
    const text = await res.text();

    if (res.status >= 400) {
      // Constant format string: endpoint is caller input and may contain "%s".
      console.error("[PROXY %d] %s %s", res.status, method, endpoint, { body, response: text.slice(0, 300) });
    }



    // Try to parse as JSON, fall back to generic error
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      return NextResponse.json(
        { error: `Upstream returned non-JSON (${res.status})` },
        { status: res.status >= 400 ? res.status : 502 }
      );
    }

    return NextResponse.json(data, { status: res.status });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Proxy error" },
      { status: 500 }
    );
  }
}
