# Alpine 3.22 ships OpenSSL 3.5, the first release with ML-KEM groups for TLS.
FROM alpine:3.22
RUN apk add --no-cache python3 openssl ca-certificates && adduser -D -u 10001 probe
COPY pqc_probe.py /app/pqc_probe.py
USER 10001
ENTRYPOINT ["python3", "/app/pqc_probe.py"]
