import { DataTable, type DataTableColumnDef } from "@dynatrace/strato-components/tables";
import React, { useMemo } from "react";
import { formatDate, Nothing, PageHeader, VerdictLabel } from "../components/common";
import { Widget } from "../components/Widget";
import { WIDGETS } from "../components/widgets";
import { libraryVerdict, text } from "../model/scoring";
import { useAppState, useQueries } from "../state/AppState";

export const Libraries = () => (
  <>
    <PageHeader title="Libraries">
      Whether the software that handles TLS can use PQC key exchange. A version that supports it still has to be configured to use it.
    </PageHeader>
    <Widget {...WIDGETS.libraries} description="Detected by OneAgent"><LibraryTable /></Widget>
    <Widget {...WIDGETS.components} description="Reported by Dynatrace Application Security"><ComponentTable /></Widget>
  </>
);

const LibraryTable = () => {
  const { config } = useAppState();
  const { rows } = useQueries(WIDGETS.libraries.queries);
  const data = useMemo(
    () =>
      (rows.technologies ?? []).map((row) => ({
        technology: text(row.technology) ?? "Unknown",
        version: text(row.version) ?? "Not reported",
        host: text(row.host) ?? "Unknown",
        process: text(row.process) ?? "Unknown",
        verdict: libraryVerdict(text(row.technology) ?? "", text(row.version), config.libraries),
      })),
    [rows, config]
  );
  const columns = useMemo<DataTableColumnDef<(typeof data)[number]>[]>(
    () => [
      { id: "technology", header: "Technology", accessor: "technology", width: 130 },
      { id: "version", header: "Version", accessor: "version", width: 130 },
      {
        id: "verdict",
        header: "Supports ML-KEM",
        accessor: (r) => r.verdict.credit,
        width: 160,
        cell: ({ rowData }) => (
          <DataTable.DefaultCell><VerdictLabel result={rowData.verdict} /></DataTable.DefaultCell>
        ),
      },
      { id: "process", header: "Process", accessor: "process", width: "2fr", minWidth: 220 },
      { id: "host", header: "Host", accessor: "host", width: "2fr", minWidth: 200 },
    ],
    []
  );
  if (data.length === 0) return <Nothing title="No libraries found">OneAgent reports runtimes and their versions.</Nothing>;
  return (
    <DataTable data={data} columns={columns} sortable fullWidth>
      <DataTable.Pagination defaultPageSize={20} />
    </DataTable>
  );
};

const ComponentTable = () => {
  const { rows } = useQueries(WIDGETS.components.queries);
  const data = (rows.components ?? []).map((row) => ({
    component: text(row.component) ?? "Unknown",
    vulnerability: text(row.vulnerability) ?? "Unknown",
    risk: text(row.risk) ?? "Unknown",
    seen: formatDate(text(row.last_seen)),
  }));
  if (data.length === 0) {
    return <Nothing title="No vulnerable crypto components reported">This needs Application Security. If it is off, nothing shows here.</Nothing>;
  }
  return (
    <DataTable
      data={data}
      sortable
      fullWidth
      columns={[
        { id: "component", header: "Component", accessor: "component", width: "1fr", minWidth: 220 },
        { id: "vulnerability", header: "Vulnerability", accessor: "vulnerability", width: "2fr", minWidth: 220 },
        { id: "risk", header: "Risk", accessor: "risk", width: 110 },
        { id: "seen", header: "Last seen", accessor: "seen", width: 140 },
      ]}
    />
  );
};
