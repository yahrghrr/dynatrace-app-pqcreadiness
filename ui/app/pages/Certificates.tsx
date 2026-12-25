import { CategoricalBarChart } from "@dynatrace/strato-components/charts";
import { DataTable, type DataTableColumnDef } from "@dynatrace/strato-components/tables";
import React, { useMemo } from "react";
import { formatDate, grid, Nothing, PageHeader, VerdictLabel } from "../components/common";
import { Widget } from "../components/Widget";
import { WIDGETS } from "../components/widgets";
import { assess } from "../model/scoring";
import type { EndpointAssessment } from "../model/types";
import { useAppState, useQueries } from "../state/AppState";

type Item = EndpointAssessment & Record<string, unknown>;

export const Certificates = () => (
  <>
    <PageHeader title="Certificates">
      Which signatures your certificates use, and when they expire. Few public certificate authorities issue PQC
      certificates, so a sound classical certificate earns half points.
    </PageHeader>
    <div style={grid(360)}>
      <Widget {...WIDGETS.signatures} description="By number of endpoints"><Signatures /></Widget>
    </div>
    <Widget {...WIDGETS.certificates} description="Soonest expiry first"><CertificateTable /></Widget>
  </>
);

function useCertificates() {
  const { rows } = useQueries(WIDGETS.certificates.queries);
  const { config } = useAppState();
  return useMemo(
    () =>
      assess({ probe: rows.probe, synthetics: rows.synthetics }, { ...config, endpoints: [] })
        .filter((e) => e.certificate.signature || e.certificate.expiry)
        .sort((a, b) => (a.certificate.expiry ?? "9").localeCompare(b.certificate.expiry ?? "9")),
    [rows, config]
  );
}

const NONE = <Nothing title="No certificates yet">The TLS probe and synthetic HTTP monitors both report certificates.</Nothing>;

const Signatures = () => {
  const counts = new Map<string, number>();
  for (const { certificate } of useCertificates()) {
    const name = certificate.signature ?? "Not reported";
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  if (counts.size === 0) return NONE;
  const data = [...counts].map(([category, value]) => ({ category, value })).sort((a, b) => b.value - a.value);
  return (
    <CategoricalBarChart data={data} layout="horizontal" height={60 + data.length * 44}>
      <CategoricalBarChart.ValueAxis label="Endpoints" />
      <CategoricalBarChart.Legend hidden />
    </CategoricalBarChart>
  );
};

const CertificateTable = () => {
  const items = useCertificates();
  const now = Date.now();
  const columns = useMemo<DataTableColumnDef<Item>[]>(
    () => [
      { id: "endpoint", header: "Endpoint", accessor: "endpoint", width: "2fr", minWidth: 240 },
      { id: "signature", header: "Signature", accessor: (r) => r.certificate.signature ?? "Unknown", width: "1fr", minWidth: 180 },
      { id: "key", header: "Key", accessor: (r) => [r.certificate.keyType, r.certificate.keyBits].filter(Boolean).join(" ") || "Unknown", width: 120 },
      {
        id: "expiry",
        header: "Expires",
        accessor: (r) => r.certificate.expiry ?? "",
        width: 200,
        cell: ({ rowData }) => {
          const { expiry } = rowData.certificate;
          const days = expiry ? Math.floor((Date.parse(expiry) - now) / 86_400_000) : NaN;
          const note = Number.isNaN(days) ? "" : days < 0 ? " (expired)" : days <= 30 ? ` (${days} days left)` : "";
          return <DataTable.DefaultCell>{formatDate(expiry) + note}</DataTable.DefaultCell>;
        },
      },
      {
        id: "verdict",
        header: "PQC readiness",
        accessor: (r) => r.parts.certificate.credit,
        width: 140,
        cell: ({ rowData }) => (
          <DataTable.DefaultCell><VerdictLabel result={rowData.parts.certificate} /></DataTable.DefaultCell>
        ),
      },
    ],
    [now]
  );
  if (items.length === 0) return NONE;
  return (
    <DataTable data={items as Item[]} columns={columns} sortable fullWidth>
      <DataTable.Pagination defaultPageSize={20} />
    </DataTable>
  );
};
