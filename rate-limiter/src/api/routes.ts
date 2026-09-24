/**
 * Gateway route table: maps an incoming (method, path) to a stable, short
 * routeId BEFORE the request reaches Express routing. This is what lets the
 * limiter run first — ahead of body parsing and handlers — while still
 * limiting "per API" rather than per concrete URL (`/api/items/1` and
 * `/api/items/2` share one bucket; otherwise path params would let a client
 * mint unlimited buckets).
 */
export interface GatewayRoute {
  readonly id: string;
  readonly method: string;
  readonly pattern: string;
}

export const GATEWAY_ROUTES: readonly GatewayRoute[] = [
  { id: "items.list", method: "GET", pattern: "/api/items" },
  { id: "items.get", method: "GET", pattern: "/api/items/:id" },
  { id: "orders.create", method: "POST", pattern: "/api/orders" },
];

/** Unknown paths are still limited (shared bucket), so 404-scanning is throttled too. */
export const UNMATCHED_ROUTE_ID = "unmatched";

export type RouteResolver = (method: string, path: string) => string;

export function createRouteResolver(routes: readonly GatewayRoute[]): RouteResolver {
  const compiled = routes.map((route) => ({
    id: route.id,
    method: route.method.toUpperCase(),
    regex: patternToRegex(route.pattern),
  }));

  return (method, path) => {
    const upper = method.toUpperCase();
    return compiled.find((r) => r.method === upper && r.regex.test(path))?.id ?? UNMATCHED_ROUTE_ID;
  };
}

function patternToRegex(pattern: string): RegExp {
  const source = pattern
    .split("/")
    .map((segment) => (segment.startsWith(":") ? "[^/]+" : segment.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")))
    .join("/");
  return new RegExp(`^${source}/?$`);
}
