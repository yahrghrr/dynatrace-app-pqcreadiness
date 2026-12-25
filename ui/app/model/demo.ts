import { DEFAULT_CONFIG } from "./config";
import type { EvidenceRows } from "./scoring";
import type { AppConfig, Criticality, Row } from "./types";

/**
 * Sample data for a fictional company, "Northwind Bank", partway through its
 * PQC migration. It has the same shape as real query results, so every page
 * runs the same code in demo mode and live mode.
 */

const DAY = 86_400_000;

type Stage = "done" | "hybrid" | "tls13" | "legacy" | "weak" | "unreachable" | "unseen";

const PLAN: [name: string, stage: Stage, criticality: Criticality][] = [
  ["www", "done", 3],
  ["login", "done", 3],
  ["payments", "hybrid", 3],
  ["api", "hybrid", 3],
  ["mobile-api", "hybrid", 3],
  ["cards", "tls13", 3],
  ["swift-gateway", "legacy", 3],
  ["core-ledger", "legacy", 3],
  ["open-banking", "hybrid", 2],
  ["statements", "hybrid", 2],
  ["cdn", "done", 2],
  ["images", "hybrid", 1],
  ["blog", "hybrid", 1],
  ["careers", "hybrid", 1],
  ["status", "hybrid", 1],
  ["docs", "hybrid", 1],
  ["partners", "tls13", 2],
  ["fraud", "tls13", 2],
  ["kyc", "tls13", 2],
  ["loans", "tls13", 2],
  ["mortgages", "tls13", 2],
  ["treasury", "tls13", 2],
  ["search", "tls13", 1],
  ["notifications", "tls13", 1],
  ["reports", "tls13", 1],
  ["analytics", "tls13", 1],
  ["git", "hybrid", 2],
  ["ci", "tls13", 1],
  ["registry", "hybrid", 2],
  ["vault", "hybrid", 3],
  ["mail", "legacy", 2],
  ["hr", "legacy", 1],
  ["intranet", "legacy", 1],
  ["branch-sync", "legacy", 2],
  ["atm-gateway", "weak", 3],
  ["fax-bridge", "weak", 1],
  ["archive", "unreachable", 1],
  ["backup", "unseen", 2],
  ["print", "unseen", 1],
  ["badge", "unseen", 1],
];

const DOMAIN = "northwind-bank.example";
const endpointOf = (name: string) => `${name}.${DOMAIN}:443`;

export const DEMO_CONFIG: AppConfig = {
  ...DEFAULT_CONFIG,
  endpoints: PLAN.map(([name, , criticality]) => ({
    endpoint: endpointOf(name),
    criticality,
  })),
};

export function demoRows(now: number = Date.now()): Required<EvidenceRows> {
  const iso = (offset: number) => new Date(now + offset).toISOString();
  const seen = iso(-20 * 60_000);
  const probe: Row[] = [];
  const technologies: Row[] = [];
  const inventory: Row[] = [];

  PLAN.forEach(([name, stage], index) => {
    const host = `${name}.${DOMAIN}`;
    const endpoint = endpointOf(name);
    inventory.push({ endpoint, host, process: `nginx ${name}` });
    if (stage === "unseen") return;
    const base = { endpoint, last_seen: seen, error: null };
    if (stage === "unreachable") {
      probe.push({ ...base, status: "error", error: "Connection timed out" });
      return;
    }
    const pqc = stage === "done" || stage === "hybrid";
    const old = stage === "legacy" || stage === "weak";
    probe.push({
      ...base,
      status: "ok",
      kex_group: pqc ? "X25519MLKEM768" : old ? "secp256r1" : "X25519",
      tls_version: old ? "TLSv1.2" : "TLSv1.3",
      // eslint-disable-next-line noSecrets/no-secrets -- algorithm names
      cert_signature: stage === "done" ? "ML-DSA-65" : stage === "weak" ? "sha1WithRSAEncryption" : index % 3 ? "ecdsa-with-SHA256" : "sha256WithRSAEncryption",
      cert_key_type: stage === "done" ? "ML-DSA-65" : stage === "weak" || index % 3 === 0 ? "RSA" : "EC",
      cert_key_bits: stage === "done" ? null : stage === "weak" ? 1024 : index % 3 ? 256 : 2048,
      cert_expiry: iso((name === "fax-bridge" ? -12 : 14 + ((index * 37) % 300)) * DAY),
    });
    // Two endpoints are ready for hybrid but only their library is.
    const current = pqc || name === "cards" || name === "fraud";
    const kind = ["OPENSSL", "GO", "JAVA", "NODE_JS"][index % 4];
    const versions: Record<string, [string, string]> = {
      OPENSSL: ["3.5.4", "3.0.13"],
      GO: ["1.25.3", "1.22.8"],
      JAVA: ["27.0.1", "17.0.12"],
      NODE_JS: ["24.11.0", "20.18.1"],
    };
    technologies.push({
      technology: kind,
      version: name === "treasury" ? null : versions[kind][current ? 0 : 1],
      host,
      process: `${kind.toLowerCase()} ${name}`,
      ports: ["443"],
    });
  });

  const traffic = (name: string, pqc: number, classical: number): Row[] =>
    [
      ["X25519MLKEM768", pqc],
      ["X25519", classical],
    ].map(([kex_group, requests]) => ({
      endpoint: endpointOf(name),
      kex_group,
      tls_version: "TLSv1.3",
      requests,
      last_seen: iso(-60_000),
    }));

  return {
    probe,
    technologies,
    inventory,
    proxyLogs: [
      ...traffic("www", 81_240, 24_310),
      ...traffic("api", 40_118, 29_020),
      ...traffic("payments", 18_004, 4_120),
    ],
    cloudTrail: [
      {
        endpoint: "kms.eu-west-1.amazonaws.com:443",
        kex_group: "X25519MLKEM768",
        tls_version: "TLSv1.3",
        requests: 5210,
        last_seen: iso(-300_000),
      },
      {
        endpoint: "sts.eu-west-1.amazonaws.com:443",
        kex_group: null,
        tls_version: "TLSv1.3",
        requests: 1804,
        last_seen: iso(-240_000),
      },
    ],
    synthetics: ["www", "login", "payments"].map((name, i) => ({
      endpoint: endpointOf(name),
      cert_signature: "Signature Algorithm: SHA256withRSA",
      cert_expiry: iso((60 + i * 20) * DAY),
      last_seen: iso(-600_000),
    })),
    spans: [
      { endpoint: endpointOf("loans"), tls_version: "1.3", requests: 930, last_seen: iso(-30_000) },
      { endpoint: endpointOf("hr"), tls_version: "1.2", requests: 211, last_seen: iso(-45_000) },
    ],
    components: [
      { component: "openssl:3.0.13", vulnerability: "OpenSSL denial of service", risk: "MEDIUM", last_seen: seen },
      { component: "org.bouncycastle:bcprov-jdk18on:1.77", vulnerability: "Bouncy Castle timing side channel", risk: "HIGH", last_seen: seen },
    ],
    trend: Array.from({ length: 14 }, (_, i) => ({
      day: iso((i - 13) * DAY).slice(0, 10) + "T00:00:00.000Z",
      endpoints: i < 4 ? 30 : 36,
      pqc_endpoints: [6, 7, 7, 8, 9, 10, 10, 11, 12, 12, 13, 14, 15, 16].at(i),
    })),
  };
}
