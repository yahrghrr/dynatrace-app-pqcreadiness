import type {
  AppConfig,
  Band,
  CertificateFacts,
  EndpointAssessment,
  LibraryRule,
  PartName,
  PartResult,
  QueryId,
  ReadinessSummary,
  Row,
} from "./types";

export type EvidenceRows = Partial<Record<QueryId, Row[]>>;

export const PART_NAMES: PartName[] = [
  "keyExchange",
  "protocol",
  "library",
  "certificate",
];

export const PART_LABELS: Record<PartName, string> = {
  keyExchange: "Key exchange",
  protocol: "Protocol",
  library: "Crypto library",
  certificate: "Certificate",
};

const UNKNOWN = (reason: string): PartResult => ({
  verdict: "unknown",
  credit: 0,
  reason,
});

export function text(value: unknown): string | undefined {
  if (typeof value === "string") return value.trim() || undefined;
  if (typeof value === "number") return String(value);
  return undefined;
}

export function num(value: unknown): number | undefined {
  if (value === null || value === undefined || value === "") return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/** IANA code points of the TLS groups that contain ML-KEM. */
const PQC_CODE_POINTS = new Set([
  "0x11eb",
  "0x11ec",
  "0x11ed",
  "0x0200",
  "0x0201",
  "0x0202",
]);

export function isPqcGroup(group: string): boolean {
  const lower = group.toLowerCase();
  return lower.includes("mlkem") || PQC_CODE_POINTS.has(lower);
}

export function isPqcSignature(signature: string): boolean {
  return /ml-?dsa|slh-?dsa|falcon|fn-?dsa/i.test(signature);
}

/** "TLSv1.3", "1.3" and Dynatrace's "3" all mean TLS 1.3. */
export function normalizeTls(version: string): string {
  const match = /(\d)(?:\.(\d))?\s*$/.exec(version);
  if (!match) return version;
  if (/ssl/i.test(version)) return `SSL ${match[0].trim()}`;
  if (match[2] === undefined) return match[1] === "1" ? "TLS 1.0" : `TLS 1.${match[1]}`;
  return `TLS ${match[1]}.${match[2]}`;
}

export function compareVersions(a: string, b: string): number {
  const parts = (v: string) => v.split(/[^0-9]+/).filter(Boolean).map(Number);
  const left = parts(a);
  const right = parts(b);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const diff = (left.at(i) ?? 0) - (right.at(i) ?? 0);
    if (diff !== 0) return Math.sign(diff);
  }
  return 0;
}

export function libraryVerdict(
  technology: string,
  version: string | undefined,
  rules: LibraryRule[]
): PartResult {
  const rule = rules.find((r) => r.name.toLowerCase() === technology.toLowerCase());
  if (!rule) return UNKNOWN(`No rule for ${technology}`);
  if (!version || !/\d/.test(version)) {
    return UNKNOWN(`${technology} found, but its version is not reported`);
  }
  // Java 8 and older report themselves as 1.8.
  const actual = version.replace(/^\D+/, "").replace(/^1\.(?=[0-8](\D|$))/, rule.name === "JAVA" ? "" : "1.");
  return compareVersions(actual, rule.minVersion) >= 0
    ? { verdict: "pass", credit: 1, reason: `${technology} ${version} supports ML-KEM` }
    : {
        verdict: "fail",
        credit: 0,
        reason: `${technology} ${version} is older than ${rule.minVersion}`,
      };
}

export function certificateVerdict(cert: CertificateFacts, now: number): PartResult {
  if (cert.expiry && Date.parse(cert.expiry) < now) {
    return { verdict: "fail", credit: 0, reason: "Certificate has expired" };
  }
  const signature = cert.signature;
  if (!signature) return UNKNOWN("Signature algorithm not reported");
  if (isPqcSignature(signature)) {
    return { verdict: "pass", credit: 1, reason: `Signed with ${signature}` };
  }
  if (/md5|sha-?1(?!\d)/i.test(signature)) {
    return { verdict: "fail", credit: 0, reason: `Weak signature: ${signature}` };
  }
  const type = (cert.keyType ?? "").toUpperCase();
  const bits = cert.keyBits;
  if (bits !== undefined && ((type === "RSA" && bits < 2048) || (type === "EC" && bits < 256))) {
    return { verdict: "fail", credit: 0, reason: `Weak key: ${type} ${bits}` };
  }
  return {
    verdict: "partial",
    credit: 0.5,
    reason: "Sound today, but not a PQC signature",
  };
}

const shortHost = (host: string) => host.toLowerCase().split(".")[0];

interface Draft {
  endpoint: string;
  sources: Set<string>;
  hasEvidence: boolean;
  lastSeen?: string;
  probeError?: string;
  probeGroup?: string;
  traffic: { pqc: number; total: number };
  groups: Set<string>;
  versions: Set<string>;
  certificate: CertificateFacts;
}

function newer(a: string | undefined, b: string | undefined) {
  if (!a) return b;
  if (!b) return a;
  return Date.parse(a) >= Date.parse(b) ? a : b;
}

/** Joins the rows of every source into one record per endpoint, and scores it. */
export function assess(
  rows: EvidenceRows,
  config: AppConfig,
  now: number = Date.now()
): EndpointAssessment[] {
  const drafts = new Map<string, Draft>();
  const draft = (row: Row): Draft | undefined => {
    const endpoint = text(row.endpoint)?.toLowerCase();
    if (!endpoint) return undefined;
    let found = drafts.get(endpoint);
    if (!found) {
      found = {
        endpoint,
        sources: new Set(),
        hasEvidence: false,
        traffic: { pqc: 0, total: 0 },
        groups: new Set(),
        versions: new Set(),
        certificate: {},
      };
      drafts.set(endpoint, found);
    }
    return found;
  };

  for (const { endpoint } of config.endpoints) draft({ endpoint });
  for (const row of rows.inventory ?? []) draft(row)?.sources.add("OneAgent");

  for (const row of rows.synthetics ?? []) {
    const d = draft(row);
    if (!d) continue;
    d.sources.add("Synthetics");
    d.hasEvidence = true;
    d.lastSeen = newer(d.lastSeen, text(row.last_seen));
    d.certificate = {
      signature: signatureFrom(text(row.cert_signature)),
      expiry: text(row.cert_expiry),
    };
  }

  const traffic: [QueryId, string][] = [
    ["proxyLogs", "Server logs"],
    ["cloudTrail", "AWS CloudTrail"],
    ["spans", "Spans"],
  ];
  for (const [id, source] of traffic) {
    for (const row of rows[id] ?? []) {
      const d = draft(row);
      if (!d) continue;
      d.sources.add(source);
      d.hasEvidence = true;
      d.lastSeen = newer(d.lastSeen, text(row.last_seen));
      const version = text(row.tls_version);
      if (version && version !== "-") d.versions.add(normalizeTls(version));
      const group = text(row.kex_group);
      if (group && group !== "-") {
        const requests = num(row.requests) ?? 1;
        d.groups.add(group);
        d.traffic.total += requests;
        if (isPqcGroup(group)) d.traffic.pqc += requests;
      }
    }
  }

  for (const row of rows.probe ?? []) {
    const d = draft(row);
    if (!d) continue;
    d.sources.add("TLS probe");
    if (text(row.status) !== "ok") {
      d.probeError = text(row.error) ?? "The probe could not complete a handshake";
      continue;
    }
    d.hasEvidence = true;
    d.lastSeen = newer(d.lastSeen, text(row.last_seen));
    d.probeGroup = text(row.kex_group);
    if (d.probeGroup) d.groups.add(d.probeGroup);
    const version = text(row.tls_version);
    if (version) d.versions.add(normalizeTls(version));
    d.certificate = {
      signature: text(row.cert_signature) ?? d.certificate.signature,
      keyType: text(row.cert_key_type),
      keyBits: num(row.cert_key_bits),
      expiry: text(row.cert_expiry) ?? d.certificate.expiry,
    };
  }

  const criticality = new Map(
    config.endpoints.map((e) => [e.endpoint.toLowerCase(), e.criticality])
  );

  return [...drafts.values()].map((d) => {
    const parts: Record<PartName, PartResult> = {
      keyExchange: keyExchangeResult(d),
      protocol: protocolResult(d),
      library: libraryResult(d, rows.technologies ?? [], config.libraries),
      certificate: certificateVerdict(d.certificate, now),
    };
    const score = PART_NAMES.reduce(
      (sum, part) => sum + parts[part].credit * config.weights[part],
      0
    );
    return {
      endpoint: d.endpoint,
      criticality: criticality.get(d.endpoint) ?? (1),
      sources: [...d.sources].sort(),
      hasEvidence: d.hasEvidence,
      lastSeen: d.lastSeen,
      probeError: d.probeError,
      kexGroups: [...d.groups].sort(),
      tlsVersions: [...d.versions].sort(),
      certificate: d.certificate,
      parts,
      score: d.hasEvidence ? score : 0,
    };
  });
}

/** Synthetic events carry text such as "Signature Algorithm: SHA256withRSA". */
export function signatureFrom(details: string | undefined): string | undefined {
  if (!details) return undefined;
  const match = /signature algorithm:\s*([^\s,;]+)/i.exec(details);
  return match ? match[1] : details;
}

function keyExchangeResult(d: Draft): PartResult {
  // What real clients negotiate says more than what one probe could negotiate.
  if (d.traffic.total > 0) {
    const share = d.traffic.pqc / d.traffic.total;
    const percent = share > 0 && share < 0.01 ? "under 1" : Math.floor(share * 100);
    return {
      verdict: share === 1 ? "pass" : share > 0 ? "partial" : "fail",
      credit: share,
      reason: `${percent}% of logged requests used a PQC group`,
    };
  }
  if (d.probeGroup) {
    return isPqcGroup(d.probeGroup)
      ? { verdict: "pass", credit: 1, reason: `Negotiated ${d.probeGroup}` }
      : { verdict: "fail", credit: 0, reason: `Classical only: ${d.probeGroup}` };
  }
  return UNKNOWN("No source reports the key exchange group");
}

function protocolResult(d: Draft): PartResult {
  if (d.versions.size === 0) return UNKNOWN("TLS version not reported");
  const older = [...d.versions].filter((v) => v !== "TLS 1.3").sort();
  return older.length === 0
    ? { verdict: "pass", credit: 1, reason: "Only TLS 1.3 seen" }
    : { verdict: "fail", credit: 0, reason: `${older.join(", ")} still in use` };
}

function libraryResult(d: Draft, technologies: Row[], rules: LibraryRule[]): PartResult {
  if ([...d.groups].some(isPqcGroup)) {
    return { verdict: "pass", credit: 1, reason: "Proven by a PQC handshake" };
  }
  const split = d.endpoint.lastIndexOf(":");
  const host = shortHost(d.endpoint.slice(0, split));
  const port = d.endpoint.slice(split + 1);
  const results = technologies
    .filter(
      (row) =>
        shortHost(text(row.host) ?? "") === host &&
        Array.isArray(row.ports) &&
        row.ports.some((p) => String(p) === port)
    )
    .map((row) => libraryVerdict(text(row.technology) ?? "", text(row.version), rules));
  return (
    results.find((r) => r.verdict === "fail") ??
    results.find((r) => r.verdict === "pass") ??
    results.at(0) ??
    UNKNOWN("No library found for this endpoint")
  );
}

export function bandFor(score: number, coverage: number, config: AppConfig): Band {
  if (score >= config.bands.ready && coverage >= config.readyCoverage) return "Ready";
  if (score >= config.bands.largelyReady) return "Largely ready";
  if (score >= config.bands.inProgress) return "In progress";
  return "At risk";
}

export function summarize(
  endpoints: EndpointAssessment[],
  config: AppConfig
): ReadinessSummary {
  const assessed = endpoints.filter((e) => e.hasEvidence);
  const coverage = endpoints.length ? (100 * assessed.length) / endpoints.length : 0;
  const weight = assessed.reduce((sum, e) => sum + e.criticality, 0);
  const average = (value: (e: EndpointAssessment) => number) =>
    weight ? assessed.reduce((sum, e) => sum + e.criticality * value(e), 0) / weight : 0;
  const enough = assessed.length > 0 && coverage >= config.minCoverage;
  const score = enough ? average((e) => e.score) : null;
  return {
    coverage,
    known: endpoints.length,
    assessed: assessed.length,
    score,
    band: score === null ? null : bandFor(score, coverage, config),
    parts: {
      keyExchange: average((e) => 100 * e.parts.keyExchange.credit),
      protocol: average((e) => 100 * e.parts.protocol.credit),
      library: average((e) => 100 * e.parts.library.credit),
      certificate: average((e) => 100 * e.parts.certificate.credit),
    },
  };
}

export interface NextAction {
  title: string;
  detail: string;
  endpoints: number;
  points: number;
}

/** What would raise the score most, by points still missing over all endpoints. */
export function nextActions(
  endpoints: EndpointAssessment[],
  config: AppConfig
): NextAction[] {
  const assessed = endpoints.filter((e) => e.hasEvidence);
  const weight = assessed.reduce((sum, e) => sum + e.criticality, 0);
  const missing = endpoints.length - assessed.length;
  const make = (part: PartName, unknown: boolean, title: string, detail: string) => {
    const hit = assessed.filter(
      (e) => e.parts[part].credit < 1 && (e.parts[part].verdict === "unknown") === unknown
    );
    const lost = hit.reduce(
      (sum, e) => sum + e.criticality * (1 - e.parts[part].credit) * config.weights[part],
      0
    );
    return { title, detail, endpoints: hit.length, points: weight ? lost / weight : 0 };
  };
  const actions = [
    make("keyExchange", false, "Enable hybrid key exchange", "Turn on X25519MLKEM768 where only classical groups are in use."),
    make("keyExchange", true, "Measure key exchange", "Add these endpoints to the TLS probe, or log the group on the server."),
    make("protocol", false, "Retire TLS 1.2 and older", "PQC key exchange only exists in TLS 1.3."),
    make("protocol", true, "Measure the TLS version", "The TLS probe reports it for each endpoint."),
    make("library", false, "Upgrade crypto libraries", "Move to versions that support ML-KEM."),
    make("library", true, "Identify crypto libraries", "Install OneAgent, or prove support with a PQC handshake."),
    make("certificate", false, "Plan PQC certificates", "Fix weak or expired certificates first. PQC signatures can follow."),
    make("certificate", true, "Measure certificates", "Use the TLS probe or a synthetic HTTP monitor."),
  ]
    .filter((a) => a.endpoints > 0)
    .sort((a, b) => b.points - a.points);
  if (missing > 0) {
    actions.unshift({
      title: "Collect evidence",
      detail: "These endpoints have no TLS evidence and are not in the score.",
      endpoints: missing,
      points: 0,
    });
  }
  return actions;
}
