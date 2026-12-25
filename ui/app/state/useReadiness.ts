import { useMemo } from "react";
import { assess, summarize } from "../model/scoring";
import type { QueryId } from "../model/types";
import { useAppState, useQueries } from "./AppState";

/** Every query that feeds the endpoint list and the score. */
export const EVIDENCE: readonly QueryId[] = [
  "probe",
  "proxyLogs",
  "cloudTrail",
  "synthetics",
  "spans",
  "inventory",
  "technologies",
];

export function useReadiness() {
  const { config } = useAppState();
  const queries = useQueries(EVIDENCE);
  return useMemo(() => {
    const endpoints = assess(queries.rows, config);
    return { ...queries, endpoints, summary: summarize(endpoints, config), config };
  }, [queries, config]);
}
