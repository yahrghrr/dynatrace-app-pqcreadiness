/** One row of a DQL result. Column presence is checked against the query contract. */
export type Row = Record<string, unknown>;

export type QueryId =
  | "probe"
  | "proxyLogs"
  | "cloudTrail"
  | "synthetics"
  | "spans"
  | "inventory"
  | "technologies"
  | "components"
  | "trend";

export type Criticality = 1 | 2 | 3;

export interface TrackedEndpoint {
  endpoint: string;
  criticality: Criticality;
}

export interface LibraryRule {
  /** Technology type as Dynatrace reports it, or a component name. */
  name: string;
  /** Lowest version whose TLS stack can negotiate ML-KEM. */
  minVersion: string;
}

export interface Weights {
  keyExchange: number;
  protocol: number;
  library: number;
  certificate: number;
}

export interface AppConfig {
  weights: Weights;
  /** Lower bounds of the bands "In progress", "Largely ready" and "Ready". */
  bands: { inProgress: number; largelyReady: number; ready: number };
  /** Below this coverage (percent) no score is shown. */
  minCoverage: number;
  /** "Ready" also needs this coverage (percent). */
  readyCoverage: number;
  endpoints: TrackedEndpoint[];
  libraries: LibraryRule[];
}

export type Verdict = "pass" | "partial" | "fail" | "unknown";

export interface PartResult {
  verdict: Verdict;
  /** 0 to 1. Unknown is always 0. */
  credit: number;
  reason: string;
}

export type PartName = keyof Weights;

export interface CertificateFacts {
  signature?: string;
  keyType?: string;
  keyBits?: number;
  /** ISO timestamp. */
  expiry?: string;
}

export interface EndpointAssessment {
  endpoint: string;
  criticality: Criticality;
  sources: string[];
  hasEvidence: boolean;
  lastSeen?: string;
  probeError?: string;
  kexGroups: string[];
  tlsVersions: string[];
  certificate: CertificateFacts;
  parts: Record<PartName, PartResult>;
  score: number;
}

export type Band = "At risk" | "In progress" | "Largely ready" | "Ready";

export interface ReadinessSummary {
  /** Percent of known endpoints with TLS evidence. */
  coverage: number;
  known: number;
  assessed: number;
  /** null when coverage is under the minimum: there is not enough data. */
  score: number | null;
  band: Band | null;
  /** Average credit per part (0 to 100) over assessed endpoints, weighted by criticality. */
  parts: Record<PartName, number>;
}
