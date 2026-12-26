import { fingerprint, QUERIES } from "./queries";
import type { QueryId, Row } from "./types";

export interface SavedQuery {
  dql: string;
  /** Fingerprint of the built-in query this edit started from. */
  basedOn: string;
}

/** Dynatrace allows at most 5000 characters in a settings text field. Personal queries have no such limit. */
export const MAX_SHARED_LENGTH = 5000;

export type SavedQueries = Partial<Record<QueryId, SavedQuery>>;
export type Origin = "built-in" | "shared" | "personal" | "session";

export interface ActiveQuery {
  dql: string;
  origin: Origin;
  /** The built-in query changed after this edit was saved. */
  outdated: boolean;
}

export function activeQuery(
  id: QueryId,
  layers: { session?: SavedQueries; personal?: SavedQueries; shared?: SavedQueries }
): ActiveQuery {
  const builtIn = QUERIES[id].dql;
  for (const origin of ["session", "personal", "shared"] as const) {
    const saved = layers[origin]?.[id];
    if (saved) {
      return { dql: saved.dql, origin, outdated: saved.basedOn !== fingerprint(builtIn) };
    }
  }
  return { dql: builtIn, origin: "built-in", outdated: false };
}

/** Reads stored JSON defensively: anything unexpected is ignored, not thrown. */
export function parseSavedQueries(json: string | undefined): SavedQueries {
  if (!json) return {};
  try {
    const parsed: unknown = JSON.parse(json);
    if (typeof parsed !== "object" || parsed === null) return {};
    const result: SavedQueries = {};
    for (const [id, value] of Object.entries(parsed)) {
      const saved = value as Partial<SavedQuery> | null;
      if (id in QUERIES && typeof saved?.dql === "string" && saved.dql.trim()) {
        result[id as QueryId] = { dql: saved.dql, basedOn: String(saved.basedOn ?? "") };
      }
    }
    return result;
  } catch {
    return {};
  }
}

export interface ColumnCheck {
  ok: boolean;
  missing: string[];
  /** True when the query returned no rows, so nothing could be checked. */
  empty: boolean;
}

export function checkColumns(id: QueryId, rows: Row[]): ColumnCheck {
  if (rows.length === 0) return { ok: true, missing: [], empty: true };
  const present = new Set(rows.flatMap((row) => Object.keys(row)));
  const missing = QUERIES[id].columns.filter((column) => !present.has(column));
  return { ok: missing.length === 0, missing, empty: false };
}
