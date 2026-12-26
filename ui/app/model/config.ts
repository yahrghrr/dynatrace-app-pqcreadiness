import type { AppConfig } from "./types";

/** Dynatrace allows at most 100 entries in a settings list. */
export const MAX_ENDPOINTS = 100;

export const DEFAULT_CONFIG: AppConfig = {
  weights: { keyExchange: 45, protocol: 20, library: 20, certificate: 15 },
  bands: { inProgress: 40, largelyReady: 70, ready: 90 },
  minCoverage: 50,
  readyCoverage: 80,
  endpoints: [],
  libraries: [
    { name: "OPENSSL", minVersion: "3.5.0" },
    { name: "GO", minVersion: "1.24.0" },
    { name: "JAVA", minVersion: "27" },
    // Node.js 24.5 is the first current line that bundles OpenSSL 3.5.
    { name: "NODE_JS", minVersion: "24.5.0" },
  ],
};

/** Returns the first problem that makes a configuration unusable, or null. */
export function configProblem(config: AppConfig): string | null {
  const { weights, bands, minCoverage, readyCoverage } = config;
  const values = [weights.keyExchange, weights.protocol, weights.library, weights.certificate];
  if (values.some((w) => !Number.isFinite(w) || w < 0)) {
    return "Weights must be zero or more.";
  }
  if (values.reduce((a, b) => a + b, 0) !== 100) {
    return "The four weights must add up to 100.";
  }
  if (
    !(
      0 < bands.inProgress &&
      bands.inProgress < bands.largelyReady &&
      bands.largelyReady < bands.ready &&
      bands.ready <= 100
    )
  ) {
    return "Band limits must rise from left to right and stay between 1 and 100.";
  }
  if (!(minCoverage >= 0 && minCoverage <= readyCoverage && readyCoverage <= 100)) {
    return "Coverage limits must be between 0 and 100, and the one for Ready can't be the lower.";
  }
  if (config.endpoints.length > MAX_ENDPOINTS) {
    return `You can list up to ${MAX_ENDPOINTS} endpoints. This list has ${config.endpoints.length}.`;
  }
  if (config.endpoints.some((e) => !isEndpoint(e.endpoint))) {
    return "Write each endpoint as host:port, for example shop.example.com:443.";
  }
  const names = config.endpoints.map((e) => e.endpoint.toLowerCase());
  if (new Set(names).size !== names.length) {
    return "An endpoint is listed twice.";
  }
  if (config.libraries.some((l) => !l.name.trim() || !/^\d+(\.\d+)*$/.test(l.minVersion))) {
    return "Each library needs a name and a version such as 3.5.0.";
  }
  return null;
}

export function isEndpoint(value: string): boolean {
  const match = /^([a-z0-9_.-]+|\[[0-9a-f:]+\]):(\d{1,5})$/i.exec(value);
  return match !== null && Number(match[2]) > 0 && Number(match[2]) <= 65535;
}
