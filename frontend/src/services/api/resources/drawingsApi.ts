import {
  deleteJson,
  getJson,
  postJson,
  putJson,
} from "@/services/api/client";
import type { Drawing, DrawingTemplate } from "@/types";

export interface BackendDrawing {
  id: string;
  symbol: string;
  toolType: string;
  payload: Drawing;
  locked: boolean;
  hidden: boolean;
  clientId?: string;
  revision: number;
  clientRevision?: number;
  deletedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface BackendDrawingWrite {
  symbol: string;
  toolType: string;
  payload: Drawing;
  locked?: boolean;
  hidden?: boolean;
  clientId?: string;
  clientRevision?: number;
  expectedRevision?: number;
}

export interface BackendDrawingDelete {
  id?: string;
  clientId?: string;
  symbol?: string;
  expectedRevision?: number;
}

export interface BackendDrawingBatchRequest {
  upserts: BackendDrawingWrite[];
  deletes: BackendDrawingDelete[];
}

export interface BackendDrawingBatchResponse {
  upserted: BackendDrawing[];
  deleted: number;
}

export interface BackendDrawingTemplate {
  id: string;
  name: string;
  family: DrawingTemplate["family"];
  style: Partial<DrawingTemplate>;
  createdAt: string;
  updatedAt: string;
}

export interface BackendDrawingTemplateWrite {
  name: string;
  family: DrawingTemplate["family"];
  style: Partial<DrawingTemplate>;
}

export interface BackendDrawingToolFavorites {
  tools: string[];
  updatedAt: string;
}

function encodeQuery(value: string): string {
  return encodeURIComponent(value);
}

function encodePath(value: string): string {
  return encodeURIComponent(value);
}

export async function listDrawings(symbol: string): Promise<BackendDrawing[]> {
  return getJson<BackendDrawing[]>(`drawings?symbol=${encodeQuery(symbol)}`);
}

/** Drawings bound to one layout, for every symbol. */
export async function listLayoutDrawings(layoutId: string): Promise<BackendDrawing[]> {
  return getJson<BackendDrawing[]>(`drawings?layoutId=${encodeQuery(layoutId)}`);
}

export async function syncDrawingsBatch(
  payload: BackendDrawingBatchRequest,
): Promise<BackendDrawingBatchResponse> {
  return postJson<BackendDrawingBatchResponse>("drawings/batch", payload);
}

export async function saveDrawingTemplate(
  payload: BackendDrawingTemplateWrite,
): Promise<BackendDrawingTemplate> {
  return postJson<BackendDrawingTemplate>("drawing-templates", payload);
}

export async function deleteDrawingTemplate(id: string): Promise<void> {
  await deleteJson<{ ok: boolean }>(`drawing-templates/${encodePath(id)}`);
}

export async function getDrawingToolFavorites(): Promise<BackendDrawingToolFavorites> {
  return getJson<BackendDrawingToolFavorites>("drawing-tool-favorites");
}

export async function replaceDrawingToolFavorites(
  tools: string[],
): Promise<BackendDrawingToolFavorites> {
  return putJson<BackendDrawingToolFavorites>("drawing-tool-favorites", {
    tools,
  });
}
