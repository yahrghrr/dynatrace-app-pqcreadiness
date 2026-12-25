import { Button } from "@dynatrace/strato-components/buttons";
import { Flex } from "@dynatrace/strato-components/layouts";
import { Sheet } from "@dynatrace/strato-components/overlays";
import { DataTable, type DataTableColumnDef } from "@dynatrace/strato-components/tables";
import { Heading, Paragraph, Text } from "@dynatrace/strato-components/typography";
import React, { useMemo, useState } from "react";
import { PART_LABELS, PART_NAMES } from "../model/scoring";
import type { EndpointAssessment } from "../model/types";
import { CRITICALITY, formatDate, VerdictLabel, wholeScore } from "./common";

type Item = EndpointAssessment & Record<string, unknown>;

export const EndpointTable = ({ endpoints, paginated }: { endpoints: EndpointAssessment[]; paginated?: boolean }) => {
  const [selected, setSelected] = useState<EndpointAssessment | null>(null);
  const columns = useMemo<DataTableColumnDef<Item>[]>(
    () => [
      {
        id: "endpoint",
        header: "Endpoint",
        accessor: "endpoint",
        width: "3fr",
        minWidth: 260,
        cell: ({ rowData }) => (
          <DataTable.DefaultCell>
            <Button size="condensed" onClick={() => setSelected(rowData)} aria-label={`Details of ${rowData.endpoint}`}>
              {rowData.endpoint}
            </Button>
          </DataTable.DefaultCell>
        ),
      },
      {
        id: "criticality",
        header: "Criticality",
        accessor: "criticality",
        width: 100,
        cell: ({ rowData }) => <DataTable.DefaultCell>{CRITICALITY[rowData.criticality]}</DataTable.DefaultCell>,
      },
      {
        id: "score",
        header: "Score",
        accessor: (row) => (row.hasEvidence ? row.score : -1),
        width: 90,
        alignment: "right",
        cell: ({ rowData }) => (
          <DataTable.DefaultCell>{rowData.hasEvidence ? wholeScore(rowData.score) : "No data"}</DataTable.DefaultCell>
        ),
      },
      ...PART_NAMES.map(
        (part): DataTableColumnDef<Item> => ({
          id: part,
          header: PART_LABELS[part],
          accessor: (row) => row.parts[part].credit,
          minWidth: 130,
          width: "1fr",
          cell: ({ rowData }) => (
            <DataTable.DefaultCell>
              <VerdictLabel result={rowData.parts[part]} />
            </DataTable.DefaultCell>
          ),
        })
      ),
    ],
    []
  );
  return (
    <>
      <DataTable data={endpoints as Item[]} columns={columns} sortable fullWidth>
        {paginated && <DataTable.Pagination defaultPageSize={20} />}
      </DataTable>
      {selected && <EndpointDetails endpoint={selected} onClose={() => setSelected(null)} />}
    </>
  );
};

const EndpointDetails = ({ endpoint: e, onClose }: { endpoint: EndpointAssessment; onClose: () => void }) => {
  const { certificate: cert } = e;
  const facts: [string, string][] = [
    ["Criticality", CRITICALITY[e.criticality]],
    ["Sources", e.sources.join(", ") || "None"],
    ["Last evidence", e.lastSeen ? new Date(e.lastSeen).toLocaleString() : "None"],
    ["Groups seen", e.kexGroups.join(", ") || "None"],
    ["TLS versions seen", e.tlsVersions.join(", ") || "None"],
    ["Certificate signature", cert.signature ?? "Unknown"],
    ["Certificate key", cert.keyType ? [cert.keyType, cert.keyBits].filter(Boolean).join(" ") : "Unknown"],
    ["Certificate expires", formatDate(cert.expiry)],
  ];
  if (e.probeError) facts.push(["Last probe error", e.probeError]);
  return (
    <Sheet title={e.endpoint} show onDismiss={onClose} actions={<Button onClick={onClose}>Close</Button>}>
      <Flex flexDirection="column" gap={24} padding={16}>
        <Text textStyle="base-emphasized">
          {e.hasEvidence ? `Score ${wholeScore(e.score)} out of 100` : "No TLS evidence, so no score"}
        </Text>
        <Flex flexDirection="column" gap={12}>
          {PART_NAMES.map((part) => (
            <Flex key={part} flexDirection="column" gap={4}>
              <Flex gap={12} alignItems="center">
                <Heading level={3} style={{ fontSize: 14, lineHeight: "20px", minWidth: 120 }}>{PART_LABELS[part]}</Heading>
                <VerdictLabel result={e.parts[part]} />
              </Flex>
              <Paragraph>{e.parts[part].reason}</Paragraph>
            </Flex>
          ))}
        </Flex>
        <dl style={{ display: "grid", gridTemplateColumns: "minmax(140px, auto) 1fr", gap: "8px 16px", margin: 0 }}>
          {facts.map(([name, value]) => (
            <React.Fragment key={name}>
              <dt><Text>{name}</Text></dt>
              <dd style={{ margin: 0, overflowWrap: "anywhere" }}><Text>{value}</Text></dd>
            </React.Fragment>
          ))}
        </dl>
      </Flex>
    </Sheet>
  );
};
