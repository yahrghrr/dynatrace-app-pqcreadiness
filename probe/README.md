# TLS probe

Dynatrace records the TLS version and cipher of a connection, but not the key exchange group. The group is what shows
whether a connection is protected against a future quantum computer. This probe makes one TLS handshake per endpoint,
offers PQC and classical groups, and sends what was agreed to Dynatrace as a log record. It sends no request to the
application behind the endpoint.

It needs Python 3.10+ and OpenSSL 3.5+. The container image has both.

## Try it without sending anything

```bash
docker build -t pqc-probe probe/
docker run --rm pqc-probe --dry-run shop.example.com
```

## Send results to Dynatrace

Create an access token with the `logs.ingest` scope, then:

```bash
export DT_LOGS_URL="https://<your-environment-id>.live.dynatrace.com/api/v2/logs/ingest"
export DT_LOGS_TOKEN="<token>"
docker run --rm -e DT_LOGS_URL -e DT_LOGS_TOKEN pqc-probe shop.example.com api.example.com:8443
```

Only probe endpoints you are allowed to test.

| Option | What it does |
| --- | --- |
| `--file FILE` | Reads endpoints from a file, one per line. `#` starts a comment. |
| `--dry-run` | Prints the records and sends nothing. |
| `--timeout N` | Seconds per endpoint. Default 10. |
| `--openssl PATH` | Uses another OpenSSL. The `OPENSSL` variable does the same. |

Mail and similar ports that start in plain text use STARTTLS automatically. See `STARTTLS` in `pqc_probe.py` for the list.

## Run it every hour

`kubernetes.yaml` has a CronJob. The steps to fill in are at the top of the file. Run it inside your network if you want
to reach internal endpoints.

## What it sends

Each record has `log.source` set to `pqc-probe`, and:

| Field | Example |
| --- | --- |
| `pqc.endpoint` | `shop.example.com:443` |
| `pqc.status` | `ok` or `error` |
| `pqc.error` | `Connection refused` |
| `pqc.tls.group` | `X25519MLKEM768` |
| `pqc.tls.version` | `TLSv1.3` |
| `pqc.tls.cipher` | `TLS_AES_256_GCM_SHA384` |
| `pqc.cert.signature`, `pqc.cert.key_type`, `pqc.cert.key_bits`, `pqc.cert.not_after` | `ecdsa-with-SHA256`, `EC`, `256`, `2027-03-01T00:00:00Z` |

The probe reports the certificate but does not check that it is trusted.
