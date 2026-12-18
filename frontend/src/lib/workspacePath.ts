/** Preserve tenant context when a workspace page opens a route in a new tab. */
export function withWorkspace(path: string): string {
  const workspaceId = new URLSearchParams(window.location.search).get("workspace");
  if (!workspaceId) return path;
  return `${path}${path.includes("?") ? "&" : "?"}workspace=${encodeURIComponent(workspaceId)}`;
}
