import { DataTable } from "@dynatrace/strato-components/tables";
import { Link } from "@dynatrace/strato-components/typography";
import React from "react";
import { Link as RouterLink } from "react-router-dom";
import { PageHeader, Status } from "../components/common";
import { Widget } from "../components/Widget";
import { WIDGETS } from "../components/widgets";
import { QUERIES } from "../model/queries";
import { text } from "../model/scoring";
import type { QueryId } from "../model/types";
import { useQueries } from "../state/AppState";

const PROVES: Partial<Record<QueryId, string>> = {
  probe: "Key exchange, TLS version, certificate",
  proxyLogs: "Key exchange and TLS version of real clients",
  cloudTrail: "Key exchange and TLS version of calls to AWS",
  synthetics: "Certificate only",
  spans: "TLS version only",
  inventory: "Which endpoints exist",
  technologies: "Library versions",
  components: "Known flaws in crypto libraries",
};

export const DataSources = () => (
  <>
    <PageHeader title="Data sources">
      What is connected and what is missing. Only the TLS probe and logs that record the group can prove PQC key exchange.
    </PageHeader>
    <Widget {...WIDGETS.sources}><SourceTable /></Widget>
  </>
);

const SourceTable = () => {
  const { rows, errors } = useQueries(WIDGETS.sources.queries);
  const data = WIDGETS.sources.queries.map((id) => {
    const found = rows[id] ?? [];
    const last = found
      .map((r) => text(r.last_seen))
      .filter((v): v is string => v !== undefined)
      .sort()
      .at(-1);
    const failed = errors.find((e) => e.id === id);
    return {
      id,
      name: QUERIES[id].title,
      proves: PROVES[id] ?? "",
      records: found.length,
      last: last ? new Date(last).toLocaleString() : "—",
      status: failed ? "Error" : found.length ? "Receiving data" : "No data",
    };
  });
  return (
    <DataTable
      data={data}
      fullWidth
      columns={[
        { id: "name", header: "Source", accessor: "name", width: "2fr", minWidth: 260 },
        {
          id: "status",
          header: "Status",
          accessor: "status",
          width: 160,
          cell: ({ rowData }) => (
            <DataTable.DefaultCell>
              <Status
                label={rowData.status}
                status={rowData.status === "Error" ? "critical" : rowData.records ? "ideal" : "neutral"}
              />
            </DataTable.DefaultCell>
          ),
        },
        { id: "proves", header: "What it tells you", accessor: "proves", width: "2fr", minWidth: 260 },
        { id: "records", header: "Records", accessor: "records", width: 100, alignment: "right" },
        { id: "last", header: "Last data", accessor: "last", width: 200 },
        {
          id: "setup",
          header: "Set up",
          accessor: "id",
          width: 120,
          cell: () => (
            <DataTable.DefaultCell>
              <Link as={RouterLink} to="/guide">Open guide</Link>
            </DataTable.DefaultCell>
          ),
        },
      ]}
    />
  );
};
