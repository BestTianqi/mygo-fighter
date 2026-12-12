// Only the compiled TOY client uses cross-origin transport. Never take a
// credential destination from the parent iframe, a room code or query string.
export const toyClient = import.meta.env?.MODE === "toy";
export const publicGameURL = (() => {
  const fallback = "https://mygo-123-57-149-254.sslip.io/";
  const configured = import.meta.env?.VITE_PUBLIC_GAME_URL?.trim();
  if (!configured) return fallback;
  try {
    const url = new URL(configured);
    return url.protocol === "https:" && !url.username && !url.password
      ? url.href
      : fallback;
  } catch {
    return fallback;
  }
})();

export function roomAPI(name: string) {
  const path = "/api/" + name;
  return toyClient ? new URL(path, publicGameURL).href : path;
}

export function roomSocket(code: string) {
  const url = new URL("/ws", toyClient ? publicGameURL : location.href);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.searchParams.set("room", code);
  return url.href;
}
