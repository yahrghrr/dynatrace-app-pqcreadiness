import { describe, expect, it } from "vitest";
import { configProblem, DEFAULT_CONFIG } from "../ui/app/model/config";
import {
  assess,
  bandFor,
  certificateVerdict,
  isPqcGroup,
  libraryVerdict,
  nextActions,
  normalizeTls,
  signatureFrom,
  summarize,
} from "../ui/app/model/scoring";
import type { AppConfig, Row } from "../ui/app/model/types";

const NOW = Date.parse("2026-12-25T00:00:00Z");
const probe = (endpoint: string, extra: Row = {}): Row => ({
  endpoint,
  status: "ok",
  kex_group: "X25519MLKEM768",
  tls_version: "TLSv1.3",
  cert_signature: "ecdsa-with-SHA256",
  cert_key_type: "EC",
  cert_key_bits: "256",
  cert_expiry: "2027-06-01T00:00:00Z",
  last_seen: "2026-12-24T00:00:00Z",
  ...extra,
});
const config = (extra: Partial<AppConfig> = {}): AppConfig => ({ ...DEFAULT_CONFIG, ...extra });

describe("the worked example in the plan", () => {
  const cfg = config({ endpoints: [{ endpoint: "critical:443", criticality: 3 }] });
  const result = assess(
    { probe: [probe("critical:443"), probe("minor:443", { kex_group: "X25519" })] },
    cfg,
    NOW
  );
  it("scores each endpoint", () => {
    expect(result.map((e) => e.score)).toEqual([92.5, 27.5]);
  });
  it("weights by criticality", () => {
    expect(summarize(result, cfg).score).toBeCloseTo(76.25);
    expect(summarize(result, cfg).band).toBe("Largely ready");
  });
});

describe("unknown is never ready", () => {
  it("leaves endpoints without evidence out of the score, and lowers coverage", () => {
    const rows = { probe: [probe("a:443")], inventory: [{ endpoint: "b:443" }] };
    const summary = summarize(assess(rows, config(), NOW), config());
    expect(summary).toMatchObject({ coverage: 50, known: 2, assessed: 1, score: 92.5 });
    // A high score with low coverage is not "Ready".
    expect(summary.band).toBe("Largely ready");
  });
  it("shows no score under the coverage minimum", () => {
    const rows = {
      probe: [probe("a:443")],
      inventory: [{ endpoint: "b:443" }, { endpoint: "c:443" }],
    };
    expect(summarize(assess(rows, config(), NOW), config())).toMatchObject({ score: null, band: null });
  });
  it("shows no score with no endpoints", () => {
    expect(summarize([], config({ minCoverage: 0 })).score).toBeNull();
  });
  it("treats a failed probe as no evidence, and keeps the error", () => {
    const [e] = assess({ probe: [probe("a:443", { status: "error", error: "timed out" })] }, config(), NOW);
    expect(e).toMatchObject({ hasEvidence: false, score: 0, probeError: "timed out" });
  });
  it("gives certificate-only evidence no credit for key exchange", () => {
    const [e] = assess(
      { synthetics: [{ endpoint: "a:443", cert_signature: "Signature Algorithm: SHA256withRSA" }] },
      config(),
      NOW
    );
    expect(e.parts.keyExchange.verdict).toBe("unknown");
    expect(e.score).toBe(7.5);
  });
});

describe("combining sources", () => {
  it("prefers real traffic over the probe", () => {
    const rows = {
      probe: [probe("A:443")],
      proxyLogs: [
        { endpoint: "a:443", kex_group: "0x11ec", tls_version: "TLSv1.3", requests: "30" },
        { endpoint: "a:443", kex_group: "X25519", tls_version: "TLSv1.3", requests: "70" },
      ],
    };
    const [e, ...rest] = assess(rows, config(), NOW);
    expect(rest).toHaveLength(0);
    expect(e.parts.keyExchange).toMatchObject({ verdict: "partial", credit: 0.3 });
    expect(e.sources).toEqual(["Server logs", "TLS probe"]);
  });
  it("fails the protocol part when any older version is seen", () => {
    const rows = {
      probe: [probe("a:443")],
      spans: [{ endpoint: "a:443", tls_version: "1.2", requests: 1 }],
    };
    expect(assess(rows, config(), NOW)[0].parts.protocol.verdict).toBe("fail");
  });
  it("finds the library by host and port, whatever the host's domain", () => {
    const rows = {
      probe: [probe("web1:443", { kex_group: "X25519" })],
      technologies: [
        { technology: "NODE_JS", version: "18.0.0", host: "WEB1.internal.example", ports: ["443"] },
        { technology: "GO", version: "1.25", host: "web1", ports: ["9000"] },
      ],
    };
    expect(assess(rows, config(), NOW)[0].parts.library.verdict).toBe("fail");
  });
  it("skips rows with no endpoint", () => {
    expect(assess({ probe: [{ status: "ok" }] }, config(), NOW)).toEqual([]);
  });
});

describe("readings", () => {
  it.each([
    ["X25519MLKEM768", true],
    ["SecP256r1MLKEM768", true],
    ["0x11EC", true],
    ["X25519", false],
    ["prime256v1", false],
  ])("group %s", (group, expected) => expect(isPqcGroup(group)).toBe(expected));

  it.each([
    ["TLSv1.3", "TLS 1.3"],
    ["1.3", "TLS 1.3"],
    ["3", "TLS 1.3"],
    ["1.2", "TLS 1.2"],
    ["TLSv1", "TLS 1.0"],
    ["SSLv3", "SSL 3"],
  ])("TLS version %s", (raw, expected) => expect(normalizeTls(raw)).toBe(expected));

  it.each([
    ["OPENSSL", "3.5.0", "pass"],
    ["OPENSSL", "3.10.1", "pass"],
    ["OPENSSL", "3.0.13", "fail"],
    ["GO", "go1.24.2", "pass"],
    ["GO", undefined, "unknown"],
    ["JAVA", "1.8.0_402", "fail"],
    ["JAVA", "27.0.1", "pass"],
    ["PHP", "8.3", "unknown"],
  ])("library %s %s", (name, version, expected) =>
    expect(libraryVerdict(name, version, DEFAULT_CONFIG.libraries).verdict).toBe(expected)
  );

  it.each([
    [{ signature: "ML-DSA-65" }, "pass"],
    [{ signature: "sha256WithRSAEncryption", keyType: "RSA", keyBits: 2048 }, "partial"],
    [{ signature: "sha256WithRSAEncryption", keyType: "RSA", keyBits: 1024 }, "fail"],
    [{ signature: "sha1WithRSAEncryption" }, "fail"],
    [{ signature: "ML-DSA-65", expiry: "2020-01-01T00:00:00Z" }, "fail"],
    [{}, "unknown"],
  ])("certificate %j", (cert, expected) =>
    expect(certificateVerdict(cert, NOW).verdict).toBe(expected)
  );

  it("reads the signature out of synthetic details", () => {
    expect(signatureFrom("Signature Algorithm: SHA256withRSA")).toBe("SHA256withRSA");
  });
});

describe("bands, actions and configuration", () => {
  it.each([
    [39.9, 100, "At risk"],
    [40, 100, "In progress"],
    [70, 100, "Largely ready"],
    [90, 80, "Ready"],
    [95, 79, "Largely ready"],
  ])("%d at %d%% coverage", (score, coverage, band) =>
    expect(bandFor(score, coverage, DEFAULT_CONFIG)).toBe(band)
  );
  it("puts the biggest gain first, and its points match the gap", () => {
    const endpoints = assess({ probe: [probe("a:443", { kex_group: "X25519" })] }, config(), NOW);
    const actions = nextActions(endpoints, config());
    expect(actions[0]).toMatchObject({ title: "Enable hybrid key exchange", points: 45 });
    const total = actions.reduce((sum, a) => sum + a.points, 0);
    expect(total).toBeCloseTo(100 - endpoints[0].score);
  });
  it("accepts the defaults and rejects broken settings", () => {
    expect(configProblem(DEFAULT_CONFIG)).toBeNull();
    expect(configProblem(config({ weights: { keyExchange: 50, protocol: 20, library: 20, certificate: 15 } }))).toMatch(/100/);
    expect(configProblem(config({ endpoints: [{ endpoint: "no-port", criticality: 1 }] }))).toMatch(/host:port/);
    const many = Array.from({ length: 101 }, (_, i) => ({ endpoint: `host${i}:443`, criticality: 1 as const }));
    expect(configProblem(config({ endpoints: many }))).toMatch(/up to 100/);
    expect(configProblem(config({ endpoints: many.slice(1) }))).toBeNull();
    expect(configProblem(config({ bands: { inProgress: 70, largelyReady: 40, ready: 90 } }))).toMatch(/rise/);
  });
});
