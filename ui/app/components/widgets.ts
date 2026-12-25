import type { QueryId } from "../model/types";
import { EVIDENCE } from "../state/useReadiness";

const SOURCES: readonly QueryId[] = [...EVIDENCE, "components"];

/** Which queries each widget uses. Titles here are the titles on screen. */
export const WIDGETS = {
  score: { title: "Readiness score", queries: EVIDENCE },
  parts: { title: "Score by part", queries: EVIDENCE },
  trend: { title: "PQC key exchange over time", queries: ["trend"] },
  worst: { title: "Critical endpoints to fix first", queries: EVIDENCE },
  actions: { title: "Next actions", queries: EVIDENCE },
  endpoints: { title: "All endpoints", queries: EVIDENCE },
  groups: { title: "Key exchange groups in use", queries: ["probe"] },
  certificates: { title: "Certificates", queries: ["probe", "synthetics"] },
  signatures: { title: "Signature algorithms", queries: ["probe", "synthetics"] },
  libraries: { title: "Libraries and runtimes", queries: ["technologies"] },
  sources: { title: "Connected sources", queries: SOURCES },
  components: { title: "Vulnerable crypto components", queries: ["components"] },
} as const satisfies Record<string, { title: string; queries: readonly QueryId[] }>;

export const WIDGETS_BY_QUERY = Object.values(WIDGETS).reduce(
  (map, { title, queries }) => {
    for (const id of queries) (map[id] ??= []).push(title);
    return map;
  },
  {} as Record<QueryId, string[]>
);
