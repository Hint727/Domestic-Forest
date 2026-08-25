import type { Handler } from "./types";

interface Route { method: string; pattern: RegExp; keys: string[]; handler: Handler }
export class Router {
  private routes: Route[] = [];
  on(method: string, path: string, handler: Handler) {
    const keys: string[] = [];
    const source = path.split("/").map(part => part.startsWith(":") ? (keys.push(part.slice(1)), "([^/]+)") : part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("/");
    this.routes.push({ method, pattern: new RegExp(`^${source}/?$`), keys, handler }); return this;
  }
  match(method: string, path: string) {
    for (const route of this.routes) { if (route.method !== method) continue; const found = path.match(route.pattern); if (!found) continue; return { handler: route.handler, params: Object.fromEntries(route.keys.map((key, i) => [key, decodeURIComponent(found[i + 1])])) }; }
    return null;
  }
}
