#!/usr/bin/env python3
"""PQC probe: one TLS handshake per endpoint, sent to Dynatrace as a log record.

It offers hybrid ML-KEM groups first and classical groups after them, then
reports what the server chose. It needs OpenSSL 3.5 or later and nothing else.

    pqc_probe.py shop.example.com api.example.com:8443
    pqc_probe.py --file endpoints.txt --dry-run

Set DT_LOGS_URL and DT_LOGS_TOKEN to send results. The token needs only the
logs.ingest scope. Without --dry-run, both are required.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import datetime as dt
import json
import os
import re
import subprocess
import sys
import urllib.error
import urllib.request

GROUPS = (
    "X25519MLKEM768:SecP256r1MLKEM768:SecP384r1MLKEM1024:"
    "X25519:secp256r1:secp384r1:secp521r1"
)
ENDPOINT = re.compile(r"^(?P<host>[A-Za-z0-9_.-]+|\[[0-9A-Fa-f:]+\])(?::(?P<port>\d{1,5}))?$")
STARTTLS = {25: "smtp", 587: "smtp", 143: "imap", 110: "pop3", 389: "ldap", 5432: "postgres"}
BATCH = 500


def parse_endpoint(text: str) -> tuple[str, int]:
    match = ENDPOINT.match(text.strip())
    port = int(match["port"] or 443) if match else 0
    # A leading dash would reach openssl as an option.
    if not match or text.strip().startswith("-") or not 0 < port < 65536:
        raise ValueError(f"not a host or host:port: {text.strip()!r}")
    return match["host"].lower(), port


def run(args: list[str], stdin: str, timeout: float) -> tuple[int, str]:
    done = subprocess.run(
        args, input=stdin, capture_output=True, text=True, errors="replace",
        timeout=timeout, check=False,
    )
    return done.returncode, done.stdout + "\n" + done.stderr


def check_openssl(openssl: str) -> str:
    try:
        _, out = run([openssl, "version"], "", 10)
    except FileNotFoundError:
        raise SystemExit(f"{openssl} was not found. Install OpenSSL 3.5 or later.") from None
    match = re.match(r"OpenSSL (\d+)\.(\d+)", out)
    if not match or (int(match[1]), int(match[2])) < (3, 5):
        raise SystemExit(f"OpenSSL 3.5 or later is needed to offer ML-KEM. Found: {out.strip()}")
    return out.strip()


def first(pattern: str, text: str) -> str | None:
    match = re.search(pattern, text, re.MULTILINE)
    return match[1].strip() if match else None


def parse_handshake(out: str) -> dict[str, str | None]:
    """Reads the parts of `openssl s_client` output that say what was agreed."""
    group = first(r"^Negotiated TLS1\.3 group: (.+)$", out)
    if group in (None, "<NULL>"):
        # TLS 1.2, for example "Peer Temp Key: ECDH, prime256v1, 256 bits".
        key = first(r"^(?:Server|Peer) Temp Key: (.+)$", out)
        parts = [p.strip() for p in key.split(",")] if key else []
        group = parts[1] if len(parts) > 2 and parts[0] in ("ECDH", "EC") else (parts[0] if parts else None)
        if key is None and re.search(r"Cipher is (AES|DES|CAMELLIA|RC4)", out):
            group = "RSA key transport"
    # "New," names the cipher's oldest protocol, "Protocol:" the one in use.
    return {
        "group": group,
        "version": first(r"^\s*Protocol\s*: (\S+)", out) or first(r"^New, (TLSv[\d.]+|SSLv3), Cipher is", out),
        "cipher": first(r"Cipher is (\S+)", out),
    }


def parse_certificate(out: str) -> dict[str, str | None]:
    algorithm = first(r"Public Key Algorithm: (.+)$", out)
    kinds = {"rsaEncryption": "RSA", "id-ecPublicKey": "EC"}
    not_after = first(r"Not After\s*: (.+)$", out)
    expiry = None
    if not_after:
        parsed = dt.datetime.strptime(" ".join(not_after.split()), "%b %d %H:%M:%S %Y %Z")
        expiry = parsed.strftime("%Y-%m-%dT%H:%M:%SZ")
    return {
        "signature": first(r"Signature Algorithm: (.+)$", out),
        "key_type": kinds.get(algorithm or "", algorithm),
        "key_bits": first(r"Public-Key: \((\d+) bit", out),
        "not_after": expiry,
    }


def explain(out: str) -> str:
    """The reason from the first error line of a failed handshake.

    Lines look like thread:error:code:library:function:reason:file:line:detail.
    """
    match = re.search(r":error:(.+)$", out, re.MULTILINE)
    if match:
        fields = match[1].split(":")
        if len(fields) >= 4:
            reason, detail = fields[3], ":".join(fields[6:])
            return (detail if reason == "system lib" and detail else reason)[:300]
    return "The handshake did not complete"


def probe(text: str, openssl: str, timeout: float) -> dict[str, str]:
    host, port = parse_endpoint(text)
    record = {
        "log.source": "pqc-probe",
        "timestamp": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%fZ"),
        "pqc.endpoint": f"{host}:{port}",
    }
    args = [openssl, "s_client", "-connect", f"{host}:{port}", "-groups", GROUPS, "-showcerts"]
    if not host.startswith("[") and not re.fullmatch(r"[\d.]+", host):
        args += ["-servername", host]
    if port in STARTTLS:
        args += ["-starttls", STARTTLS[port]]
    try:
        _, out = run(args, "", timeout)
    except subprocess.TimeoutExpired:
        return finish(record, "error", error=f"No answer within {timeout:g} seconds")
    shake = parse_handshake(out)
    if not shake["version"] or shake["cipher"] in (None, "(NONE)"):
        return finish(record, "error", error=explain(out))
    facts = {"tls.group": shake["group"], "tls.version": shake["version"], "tls.cipher": shake["cipher"]}
    pem = re.search(r"-----BEGIN CERTIFICATE-----.+?-----END CERTIFICATE-----", out, re.DOTALL)
    if pem:
        _, cert = run([openssl, "x509", "-noout", "-text"], pem[0], 10)
        facts |= {f"cert.{k}": v for k, v in parse_certificate(cert).items()}
    return finish(record, "ok", **facts)


def probe_safely(text: str, openssl: str, timeout: float) -> dict[str, str]:
    """One endpoint with surprising output must not lose the results of the others."""
    try:
        return probe(text, openssl, timeout)
    except Exception as error:  # noqa: BLE001
        host, port = parse_endpoint(text)
        record = {"log.source": "pqc-probe", "pqc.endpoint": f"{host}:{port}"}
        return finish(record, "error", error=f"The probe failed: {type(error).__name__}: {error}"[:300])


def finish(record: dict[str, str], status: str, **facts: str | None) -> dict[str, str]:
    record["pqc.status"] = status
    record["severity"] = "info" if status == "ok" else "warn"
    record |= {f"pqc.{k}": v for k, v in facts.items() if v}
    what = record.get("pqc.tls.group") or record.get("pqc.error") or "group not reported"
    record["content"] = f"PQC probe {record['pqc.endpoint']}: {status}, {what}"
    return record


def send(records: list[dict[str, str]], url: str, token: str) -> None:
    for start in range(0, len(records), BATCH):
        request = urllib.request.Request(
            url,
            data=json.dumps(records[start : start + BATCH]).encode(),
            headers={"Content-Type": "application/json; charset=utf-8", "Authorization": f"Api-Token {token}"},
            method="POST",
        )
        with urllib.request.urlopen(request, timeout=30) as response:
            if response.status == 200:
                # 204 means all accepted. 200 means only some were.
                print(f"Partly accepted: {response.read().decode(errors='replace')}", file=sys.stderr)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("endpoints", nargs="*", help="host or host:port (default port 443)")
    parser.add_argument("--file", help="file with one endpoint per line; # starts a comment")
    parser.add_argument("--dry-run", action="store_true", help="print the records and send nothing")
    parser.add_argument("--timeout", type=float, default=10, help="seconds per endpoint (default 10)")
    parser.add_argument("--openssl", default=os.environ.get("OPENSSL", "openssl"), help="path to OpenSSL 3.5 or later")
    args = parser.parse_args()

    targets = list(args.endpoints)
    if args.file:
        with open(args.file, encoding="utf-8") as lines:
            targets += [t for t in (line.split("#")[0].strip() for line in lines) if t]
    if not targets:
        parser.error("name at least one endpoint, or use --file")
    for target in targets:
        try:
            parse_endpoint(target)
        except ValueError as error:
            parser.error(str(error))
    url, token = os.environ.get("DT_LOGS_URL", ""), os.environ.get("DT_LOGS_TOKEN", "")
    if not args.dry_run and not (url.startswith("https://") and token):
        parser.error("set DT_LOGS_URL (https://...) and DT_LOGS_TOKEN, or use --dry-run")
    check_openssl(args.openssl)

    unique = list(dict.fromkeys("%s:%d" % parse_endpoint(t) for t in targets))
    with concurrent.futures.ThreadPoolExecutor(max_workers=16) as pool:
        records = list(pool.map(lambda t: probe_safely(t, args.openssl, args.timeout), unique))

    if args.dry_run:
        print(json.dumps(records, indent=2))
        return 0
    for record in records:
        print(record["content"])
    try:
        send(records, url, token)
    except urllib.error.HTTPError as error:
        print(f"Dynatrace refused the logs: HTTP {error.code} {error.read().decode(errors='replace')[:300]}", file=sys.stderr)
        return 1
    except urllib.error.URLError as error:
        print(f"Could not reach Dynatrace: {error.reason}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
