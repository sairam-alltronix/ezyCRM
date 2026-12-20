// Typed fetch layer over the FastAPI backend. Base is the relative "/api" prefix so the
// same code works in dev (Vite proxies /api → :8001) and behind a single origin in prod.
const BASE = "/api";

function redirectForUnauthorized(path: string): void {
  if (path.startsWith("/auth/") || path.startsWith("/platform/auth/")) return;
  if (path.startsWith("/platform/")) {
    window.location.assign("/platform-login");
    return;
  }
  const queryWorkspaceId = new URLSearchParams(window.location.search).get("workspace");
  const routeWorkspaceId = window.location.pathname.match(/^\/workspace\/([^/]+)\/login$/)?.[1];
  const workspaceId = queryWorkspaceId || (routeWorkspaceId ? decodeURIComponent(routeWorkspaceId) : "");
  window.location.assign(workspaceId
    ? `/workspace/${encodeURIComponent(workspaceId)}/login`
    : "/login");
}

// Fields are declared, not constructor parameter properties: tsconfig sets
// erasableSyntaxOnly, which rejects `constructor(readonly status: number)`.
export class ApiError extends Error {
  status: number;
  body: unknown;

  constructor(status: number, body: unknown) {
    super(`request failed with ${status}`);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
  }
}

type JsonBody = unknown;

/** Carry tenant context on API calls so same-origin workspaces use separate session cookies. */
export function withWorkspaceQuery(path: string): string {
  if (path.startsWith("/platform/")) return path;
  const workspaceId = new URLSearchParams(window.location.search).get("workspace");
  if (!workspaceId) return path;
  const queryIndex = path.indexOf("?");
  const pathname = queryIndex < 0 ? path : path.slice(0, queryIndex);
  const params = new URLSearchParams(queryIndex < 0 ? "" : path.slice(queryIndex + 1));
  if (!params.has("workspace")) params.set("workspace", workspaceId);
  return `${pathname}?${params.toString()}`;
}

async function request<T>(method: string, path: string, body?: JsonBody): Promise<T> {
  // Auth rides the httpOnly session cookie automatically — never add auth headers here.
  const scopedPath = withWorkspaceQuery(path);
  const res = await fetch(`${BASE}${scopedPath}`, {
    method,
    credentials: "include",
    // Never reuse a cached signed-out session response immediately after login.
    cache: "no-store",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  // FastAPI reports request-validation failures as 422 with a {detail: [...]} body.
  if (!res.ok) {
    const errBody = await res.json().catch(() => null);
    if (res.status === 401) redirectForUnauthorized(path);
    throw new ApiError(res.status, errBody);
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

// The response type is yours to declare: nothing infers across the Python boundary, so a
// TS interface here mirrors the endpoint's Pydantic model by hand — keep the two in sync.
export const apiGet = <T>(path: string) => request<T>("GET", path);
export const apiPost = <T>(path: string, body?: JsonBody) => request<T>("POST", path, body ?? null);
export const apiPut = <T>(path: string, body?: JsonBody) => request<T>("PUT", path, body ?? null);
export const apiPatch = <T>(path: string, body?: JsonBody) =>
  request<T>("PATCH", path, body ?? null);
export const apiDelete = <T>(path: string, body?: JsonBody) => request<T>("DELETE", path, body);

export async function apiUpload<T>(path: string, file: File): Promise<T> {
  const form = new FormData();
  form.append("file", file);
  return apiSubmitForm<T>(path, form);
}

export async function apiSubmitForm<T>(path: string, form: FormData): Promise<T> {
  const res = await fetch(`${BASE}${withWorkspaceQuery(path)}`, { method: "POST", credentials: "include", body: form, cache: "no-store" });
  if (!res.ok) {
    const errBody = await res.json().catch(() => null);
    if (res.status === 401) redirectForUnauthorized(path);
    throw new ApiError(res.status, errBody);
  }
  return (await res.json()) as T;
}

export interface ExcelSheetData {
  name: string;
  headers: string[];
  rows: (string | number | boolean | null)[][];
}

export async function downloadExcel(filename: string, sheets: ExcelSheetData[]): Promise<void> {
  const res = await fetch(`${BASE}${withWorkspaceQuery("/reports/export-excel")}`, {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ filename, sheets }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    if (res.status === 401) redirectForUnauthorized("/reports/export-excel");
    throw new ApiError(res.status, body);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename.toLowerCase().endsWith(".xlsx") ? filename : `${filename}.xlsx`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
