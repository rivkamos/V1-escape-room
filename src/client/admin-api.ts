"use client";

import type { AdminLoginResult, AdminPuzzle, AdminPuzzleInput, DraftsLoadResult } from "../shared/admin";

/**
 * Browser side of the admin API (src/server/modules/admin). The login token lives in
 * sessionStorage only: it is gone when the tab closes, and it holds nothing personal.
 */
export type ApiResult<T> = { ok: true; value: T } | { ok: false; code: string };

const TOKEN_KEY = "escape-room.admin-token";
/** Fallback when sessionStorage is unavailable: the login lasts until the page reloads. */
let memoryToken: string | null = null;

export function savedToken(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function forgetToken(): void {
  memoryToken = null;
  try {
    sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    // storage unavailable: nothing to forget
  }
}

export async function login(password: string): Promise<ApiResult<AdminLoginResult>> {
  const result = await call<AdminLoginResult>("POST", "/api/admin/login", { password }, null);
  if (result.ok) {
    try {
      sessionStorage.setItem(TOKEN_KEY, result.value.token);
    } catch {
      memoryToken = result.value.token;
    }
  }
  return result;
}

export function checkSession(): Promise<ApiResult<{ expiresAt: string }>> {
  return call("GET", "/api/admin/session");
}

export async function listPuzzles(): Promise<ApiResult<AdminPuzzle[]>> {
  const result = await call<{ puzzles: AdminPuzzle[] }>("GET", "/api/admin/puzzles");
  return result.ok ? { ok: true, value: result.value.puzzles } : result;
}

export function savePuzzle(id: string | null, input: AdminPuzzleInput): Promise<ApiResult<AdminPuzzle>> {
  return unwrap(
    id === null
      ? call("POST", "/api/admin/puzzles", input)
      : call("PUT", `/api/admin/puzzles/${encodeURIComponent(id)}`, input),
  );
}

export function setPuzzleStatus(id: string, action: "approve" | "reject"): Promise<ApiResult<AdminPuzzle>> {
  return unwrap(call("POST", `/api/admin/puzzles/${encodeURIComponent(id)}/${action}`));
}

/** Loads the content drafts (issue #19) as drafts; idempotent. */
export function loadContentDrafts(): Promise<ApiResult<DraftsLoadResult>> {
  return call("POST", "/api/admin/drafts");
}

async function unwrap(request: Promise<ApiResult<{ puzzle: AdminPuzzle }>>): Promise<ApiResult<AdminPuzzle>> {
  const result = await request;
  return result.ok ? { ok: true, value: result.value.puzzle } : result;
}

async function call<T>(
  method: string,
  path: string,
  body?: unknown,
  token: string | null = savedToken() ?? memoryToken,
): Promise<ApiResult<T>> {
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  try {
    const res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const data: unknown = await res.json();
    if (res.ok) return { ok: true, value: data as T };
    const code = (data as { error?: { code?: unknown } }).error?.code;
    return { ok: false, code: typeof code === "string" ? code : "internal_error" };
  } catch {
    return { ok: false, code: "internal_error" };
  }
}
