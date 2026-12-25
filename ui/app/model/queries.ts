import type { QueryId } from "./types";

export interface QueryDefinition {
  id: QueryId;
  title: string;
  source: string;
  description: string;
  /** Columns the app reads. An edited query must still return all of them. */
  columns: string[];
  dql: string;
}

/**
 * TLS group names and code points that contain ML-KEM. Older nginx builds log
 * the code point instead of the name.
 */
const PQC_GROUP = (field: string) =>
  `(contains(lower(${field}), "mlkem") or in(lower(${field}), {"0x11eb", "0x11ec", "0x11ed", "0x0200", "0x0201", "0x0202"}))`;

const TLS_PORTS = "{443, 636, 993, 995, 5671, 6443, 8443, 9443}";

export const QUERIES: Record<QueryId, QueryDefinition> = {
  probe: {
    id: "probe",
    title: "TLS probe: latest result per endpoint",
    source: "TLS probe",
    description:
      "The newest handshake result the probe sent for each endpoint in the last 24 hours.",
    columns: [
      "endpoint",
      "status",
      "kex_group",
      "tls_version",
      "cert_signature",
      "cert_key_type",
      "cert_key_bits",
      "cert_expiry",
      "last_seen",
      "error",
    ],
    dql: `fetch logs, from:now()-24h
| filter log.source == "pqc-probe" and isNotNull(pqc.endpoint)
| dedup pqc.endpoint, sort:{timestamp desc}
| fields endpoint = lower(pqc.endpoint),
    status = pqc.status,
    kex_group = pqc.tls.group,
    tls_version = pqc.tls.version,
    cert_signature = pqc.cert.signature,
    cert_key_type = pqc.cert.key_type,
    cert_key_bits = toLong(pqc.cert.key_bits),
    cert_expiry = toTimestamp(pqc.cert.not_after),
    last_seen = timestamp,
    error = pqc.error`,
  },
  proxyLogs: {
    id: "proxyLogs",
    title: "Web server logs: groups real clients use",
    source: "Server logs",
    description:
      "Requests per endpoint, key exchange group and TLS version, from nginx access logs written in the JSON format the Guide describes.",
    columns: ["endpoint", "kex_group", "tls_version", "requests", "last_seen"],
    dql: `fetch logs, from:now()-24h
| filter contains(content, "\\"ssl_curve\\"")
| parse content, "JSON:j"
| filter isNotNull(j[server_name]) and isNotNull(j[ssl_protocol])
| summarize {requests = count(), last_seen = max(timestamp)},
    by:{endpoint = lower(concat(toString(j[server_name]), ":", toString(j[server_port]))),
        kex_group = toString(j[ssl_curve]),
        tls_version = toString(j[ssl_protocol])}`,
  },
  cloudTrail: {
    id: "cloudTrail",
    title: "AWS CloudTrail: groups used to call AWS",
    source: "AWS CloudTrail",
    description:
      "Calls per AWS endpoint, key exchange group and TLS version, from the tlsDetails block of CloudTrail events.",
    columns: ["endpoint", "kex_group", "tls_version", "requests", "last_seen"],
    dql: `fetch logs, from:now()-24h
| filter contains(content, "\\"tlsDetails\\"")
| parse content, "JSON:j"
| filter isNotNull(j[tlsDetails][clientProvidedHostHeader])
| summarize {requests = count(), last_seen = max(timestamp)},
    by:{endpoint = lower(concat(toString(j[tlsDetails][clientProvidedHostHeader]), ":443")),
        kex_group = toString(j[tlsDetails][keyExchange]),
        tls_version = toString(j[tlsDetails][tlsVersion])}`,
  },
  synthetics: {
    id: "synthetics",
    title: "Synthetic HTTP monitors: certificates",
    source: "Synthetics",
    description:
      "Certificate signature and expiry per monitored HTTPS address. These fields are marked experimental by Dynatrace.",
    columns: ["endpoint", "cert_signature", "cert_expiry", "last_seen"],
    dql: `fetch dt.synthetic.events, from:now()-24h
| filter isNotNull(result.statistics.peer_certificate_details) or isNotNull(result.statistics.peer_certificate_expiry_date)
| summarize {url = takeAny(result.statistics.url),
    cert_details = takeLast(result.statistics.peer_certificate_details),
    cert_expiry = max(result.statistics.peer_certificate_expiry_date),
    last_seen = max(timestamp)},
    by:{dt.synthetic.monitor.id, dt.synthetic.step.id}
| filter isNotNull(url)
| parse lower(url), "('https://')? [a-z0-9.-]+:host (':' INT:port)?"
| fields endpoint = concat(host, ":", toString(coalesce(port, 443))),
    cert_signature = cert_details,
    cert_expiry,
    last_seen`,
  },
  spans: {
    id: "spans",
    title: "Spans: TLS versions seen",
    source: "Spans",
    description:
      "TLS version per server address, where instrumentation records it.",
    columns: ["endpoint", "tls_version", "requests", "last_seen"],
    dql: `fetch spans, from:now()-2h
| filter isNotNull(tls.protocol.version) and isNotNull(server.address)
| summarize {requests = count(), last_seen = max(start_time)},
    by:{endpoint = lower(concat(server.address, ":", toString(coalesce(server.port, 443)))),
        tls_version = tls.protocol.version}`,
  },
  inventory: {
    id: "inventory",
    title: "OneAgent: processes on TLS ports",
    source: "OneAgent",
    description:
      "Processes listening on ports that normally carry TLS. These are endpoints the app expects evidence for.",
    columns: ["endpoint", "host", "process"],
    dql: `smartscapeNodes PROCESS
| filter isNotNull(process.listen_ports) and isNotNull(host.name)
| expand tls_port = process.listen_ports
| filter in(toLong(tls_port), ${TLS_PORTS})
| summarize process = takeAny(name),
    by:{endpoint = lower(concat(host.name, ":", toString(tls_port))), host = host.name}`,
  },
  technologies: {
    id: "technologies",
    title: "OneAgent: technologies and versions",
    source: "OneAgent",
    description:
      "Runtimes and libraries OneAgent detected, with the processes and ports that use them.",
    columns: ["technology", "version", "host", "process", "ports"],
    dql: `fetch dt.entity.process_group_instance
| fieldsAdd softwareTechnologies, ports = listenPorts, host_id = belongs_to[dt.entity.host]
| filter isNotNull(softwareTechnologies)
| lookup [fetch dt.entity.host | fields id, entity.name], sourceField:host_id, lookupField:id, prefix:"host."
| expand tech = softwareTechnologies
| parse toString(tech), "'type:' LD:technology ',edition:' LD:edition ',version:' LD:version EOS"
| filter in(technology, {"OPENSSL", "GO", "JAVA", "NODE_JS"})
| fieldsAdd version = if(version == "null", null, else: version)
| fields technology, version, host = host.entity.name, process = entity.name, ports
| dedup {technology, version, host, process}
| limit 2000`,
  },
  components: {
    id: "components",
    title: "Vulnerable crypto components",
    source: "Vulnerability events",
    description:
      "Crypto libraries that Dynatrace reported as vulnerable in the last 24 hours.",
    columns: ["component", "vulnerability", "risk", "last_seen"],
    dql: `fetch security.events, from:now()-24h
| filter event.type == "VULNERABILITY_STATE_REPORT_EVENT"
| expand component = affected_entities.vulnerable_components.names
| filter contains(lower(component), "openssl") or contains(lower(component), "bouncycastle")
    or contains(lower(component), "bcprov") or contains(lower(component), "x/crypto")
| summarize {risk = takeLast(vulnerability.risk.level), last_seen = max(timestamp)},
    by:{component, vulnerability = vulnerability.title}
| limit 500`,
  },
  trend: {
    id: "trend",
    title: "PQC key exchange over time",
    source: "TLS probe",
    description:
      "Per day, how many probed endpoints negotiated a PQC or hybrid group, for the last 14 days.",
    columns: ["day", "endpoints", "pqc_endpoints"],
    dql: `fetch logs, from:now()-14d
| filter log.source == "pqc-probe" and pqc.status == "ok"
| fieldsAdd day = bin(timestamp, 24h), is_pqc = ${PQC_GROUP("pqc.tls.group")}
| summarize pqc = max(if(is_pqc, 1, else: 0)), by:{day, pqc.endpoint}
| summarize {endpoints = count(), pqc_endpoints = sum(pqc)}, by:{day}
| sort day asc`,
  },
};

export const QUERY_IDS = Object.keys(QUERIES) as QueryId[];

/** Short, stable fingerprint, used to notice that a built-in query has changed. */
export function fingerprint(dql: string): string {
  let hash = 5381;
  for (const char of dql.replace(/\s+/g, " ").trim()) {
    hash = ((hash * 33) ^ char.charCodeAt(0)) >>> 0;
  }
  return hash.toString(16);
}
