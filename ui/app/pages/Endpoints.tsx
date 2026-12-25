import { CategoricalBarChart } from "@dynatrace/strato-components/charts";
import { SearchInput } from "@dynatrace/strato-components/forms";
import { Flex } from "@dynatrace/strato-components/layouts";
import { Text } from "@dynatrace/strato-components/typography";
import React, { useState } from "react";
import { Nothing, PageHeader } from "../components/common";
import { EndpointTable } from "../components/EndpointTable";
import { Widget } from "../components/Widget";
import { WIDGETS } from "../components/widgets";
import { isPqcGroup, text } from "../model/scoring";
import { useQueries } from "../state/AppState";
import { useReadiness } from "../state/useReadiness";

export const Endpoints = () => (
  <>
    <PageHeader title="Endpoints">
      Every endpoint the app knows about, and what each source says about it. Select one for the reasons behind its score.
    </PageHeader>
    <Widget {...WIDGETS.endpoints}><AllEndpoints /></Widget>
    <Widget {...WIDGETS.groups} description="Negotiated with the TLS probe, by number of endpoints"><Groups /></Widget>
  </>
);

const AllEndpoints = () => {
  const { endpoints } = useReadiness();
  const [search, setSearch] = useState("");
  if (endpoints.length === 0) {
    return <Nothing title="No endpoints yet">Start the TLS probe, or list your endpoints in Settings.</Nothing>;
  }
  const shown = endpoints.filter((e) => e.endpoint.includes(search.trim().toLowerCase()));
  return (
    <Flex flexDirection="column" gap={12}>
      <Flex gap={16} alignItems="center">
        <SearchInput value={search} onChange={setSearch} placeholder="Find an endpoint" aria-label="Find an endpoint" />
        <Text>{shown.length} of {endpoints.length}</Text>
      </Flex>
      <EndpointTable endpoints={shown} paginated />
    </Flex>
  );
};

const Groups = () => {
  const { rows } = useQueries(WIDGETS.groups.queries);
  const counts = new Map<string, number>();
  for (const row of rows.probe ?? []) {
    const group = text(row.kex_group);
    if (!group) continue;
    const label = isPqcGroup(group) ? `${group} (PQC)` : group;
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  if (counts.size === 0) return <Nothing title="No groups yet">The TLS probe reports the group for each endpoint.</Nothing>;
  const data = [...counts].map(([category, value]) => ({ category, value })).sort((a, b) => b.value - a.value);
  return (
    <CategoricalBarChart data={data} layout="horizontal" height={60 + data.length * 44}>
      <CategoricalBarChart.ValueAxis label="Endpoints" />
      <CategoricalBarChart.Legend hidden />
    </CategoricalBarChart>
  );
};
