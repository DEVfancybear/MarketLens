import {
  deleteJson,
  getJson,
  patchJson,
  postJson,
  putJson,
} from "@/services/api/client";

export interface BackendWatchlistSection {
  id: string;
  title: string;
  index: number;
}

export interface BackendWatchlist {
  id: string;
  name: string;
  position: number;
  symbols: string[];
  sections?: BackendWatchlistSection[];
  shared?: boolean;
  active?: boolean;
  sortKey?: "manual" | "symbol" | "price" | "change" | "changeAbs" | "volume";
  sortDir?: "asc" | "desc";
  /** The list's version: grows with every layout write and versioned PATCH; absent from an older API. */
  layoutVersion?: number;
}

export interface UpdateWatchlistPayload {
  name?: string;
  position?: number;
  shared?: boolean;
  sortKey?: "manual" | "symbol" | "price" | "change" | "changeAbs" | "volume";
  sortDir?: "asc" | "desc";
  /** layoutVersion this copy was read at: an older one is refused with 409. */
  baseVersion?: number;
}

export interface ReplaceWatchlistLayoutPayload {
  symbols: string[];
  sections: Array<{
    title: string;
    index: number;
  }>;
  sortKey?: "manual" | "symbol" | "price" | "change" | "changeAbs" | "volume";
  sortDir?: "asc" | "desc";
  /** layoutVersion this copy was read at: an older one is refused with 409. */
  baseVersion?: number;
}

interface DeleteWatchlistResponse {
  ok: boolean;
}

function encodePathSegment(value: string): string {
  return encodeURIComponent(value);
}

export async function listWatchlists(): Promise<BackendWatchlist[]> {
  return getJson<BackendWatchlist[]>("watchlists");
}

export async function createWatchlist(name: string): Promise<BackendWatchlist> {
  return postJson<BackendWatchlist>("watchlists", { name });
}

export async function updateWatchlist(
  id: string,
  payload: UpdateWatchlistPayload,
): Promise<BackendWatchlist> {
  return patchJson<BackendWatchlist>(
    `watchlists/${encodePathSegment(id)}`,
    payload,
  );
}

export async function setActiveWatchlist(id: string): Promise<BackendWatchlist> {
  return putJson<BackendWatchlist>("watchlists/active", { id });
}

export async function replaceWatchlistLayout(
  id: string,
  payload: ReplaceWatchlistLayoutPayload,
): Promise<BackendWatchlist> {
  return putJson<BackendWatchlist>(
    `watchlists/${encodePathSegment(id)}/layout`,
    payload,
  );
}

/** `baseVersion`: the layoutVersion this page read; an older one is refused with 409. */
export async function deleteWatchlist(id: string, baseVersion?: number): Promise<void> {
  const query = baseVersion === undefined ? "" : `?baseVersion=${baseVersion}`;
  await deleteJson<DeleteWatchlistResponse>(`watchlists/${encodePathSegment(id)}${query}`);
}
