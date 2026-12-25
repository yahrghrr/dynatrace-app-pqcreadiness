import { Button } from "@dynatrace/strato-components/buttons";
import { TimeseriesChart, type Timeseries } from "@dynatrace/strato-components/charts";
import { MessageContainer, ProgressBar } from "@dynatrace/strato-components/content";
import { Flex } from "@dynatrace/strato-components/layouts";
import { Paragraph, Strong, Text } from "@dynatrace/strato-components/typography";
import React from "react";
import { Link } from "react-router-dom";
import { BAND_STATUS, grid, Nothing, PageHeader, Status, wholeScore } from "../components/common";
import { EndpointTable } from "../components/EndpointTable";
import { Widget } from "../components/Widget";
import { WIDGETS } from "../components/widgets";
import { nextActions, num, PART_LABELS, PART_NAMES, text } from "../model/scoring";
import { useAppState, useQueries } from "../state/AppState";
import { useReadiness } from "../state/useReadiness";

export const Summary = () => {
  const { demo, setDemo } = useAppState();
  const { loading, summary, errors } = useReadiness();
  const noEvidence = !demo && !loading && errors.length === 0 && summary.assessed === 0;
  return (
    <>
      <PageHeader title="PQC readiness">
        How well your endpoints are protected against a future quantum computer.
      </PageHeader>
      {noEvidence && (
        <MessageContainer variant="primary">
          <MessageContainer.Title>No TLS evidence yet</MessageContainer.Title>
          <MessageContainer.Description>
            The app needs to see TLS handshakes before it can score anything. The guide shows how to
            connect the first source, and demo mode shows what you will get.
          </MessageContainer.Description>
          <MessageContainer.Actions>
            <Button as={Link} to="/guide" variant="accent" color="primary">Open the guide</Button>
            <Button onClick={() => setDemo(true)}>Try demo mode</Button>
          </MessageContainer.Actions>
        </MessageContainer>
      )}
      <div style={grid(360)}>
        <Widget {...WIDGETS.score}><Score /></Widget>
        <Widget {...WIDGETS.parts}><Parts /></Widget>
      </div>
      <div style={grid(360)}>
        <Widget {...WIDGETS.trend} description="Endpoints the TLS probe reached per day"><Trend /></Widget>
        <Widget {...WIDGETS.actions} description="Ordered by how much each would add to the score"><Actions /></Widget>
      </div>
      <Widget {...WIDGETS.worst} description="High and medium criticality, lowest score first"><Worst /></Widget>
    </>
  );
};

const Score = () => {
  const { summary, config } = useReadiness();
  const { queryFor } = useAppState();
  const edited = WIDGETS.score.queries.filter((id) => queryFor(id).origin !== "built-in").length;
  const { weights } = config;
  const coverage = Math.floor(summary.coverage);
  return (
    <Flex flexDirection="column" gap={12}>
      {summary.score === null || summary.band === null ? (
        <Flex flexDirection="column" gap={4}>
          <Text style={{ fontSize: 32, lineHeight: "40px", fontWeight: 600 }}>Not enough data</Text>
          <Text>A score needs evidence for at least {config.minCoverage}% of endpoints.</Text>
        </Flex>
      ) : (
        <Flex alignItems="center" gap={16} flexWrap="wrap">
          <Text style={{ fontSize: 56, lineHeight: "64px", fontWeight: 600 }}>{wholeScore(summary.score)}</Text>
          <Flex flexDirection="column" gap={4}>
            <Text>out of 100</Text>
            <Status status={BAND_STATUS[summary.band]} label={summary.band} />
          </Flex>
        </Flex>
      )}
      <ProgressBar value={summary.coverage} max={100} aria-label="Coverage">
        <ProgressBar.Label>Coverage</ProgressBar.Label>
        <ProgressBar.Value>
          {`${coverage}%, ${summary.assessed} of ${summary.known} endpoints`}
        </ProgressBar.Value>
      </ProgressBar>
      <Paragraph>
        Each endpoint earns up to {weights.keyExchange} points for key exchange, {weights.protocol} for
        protocol, {weights.library} for its crypto library and {weights.certificate} for its certificate. The
        score is their average, weighted by criticality. Endpoints without evidence lower the coverage, not the
        score.
      </Paragraph>
      {edited > 0 && (
        <Text textStyle="small">
          <Strong>{edited === 1 ? "An edited query feeds" : `${edited} edited queries feed`} this score.</Strong>
        </Text>
      )}
    </Flex>
  );
};

const Parts = () => {
  const { summary, config } = useReadiness();
  if (summary.assessed === 0) return <Nothing title="Nothing to score yet">Parts appear once an endpoint has evidence.</Nothing>;
  return (
    <Flex flexDirection="column" gap={16}>
      {PART_NAMES.map((part) => {
        const percent = summary.parts[part];
        return (
          <ProgressBar
            key={part}
            value={percent}
            max={100}
            color={percent >= 90 ? "success" : percent >= 40 ? "warning" : "critical"}
            aria-label={PART_LABELS[part]}
          >
            <ProgressBar.Label>{PART_LABELS[part]}</ProgressBar.Label>
            <ProgressBar.Value>
              {`${((percent * config.weights[part]) / 100).toFixed(1)} of ${config.weights[part]} points`}
            </ProgressBar.Value>
          </ProgressBar>
        );
      })}
    </Flex>
  );
};

const Trend = () => {
  const { rows } = useQueries(WIDGETS.trend.queries);
  const days = (rows.trend ?? []).flatMap((row) => {
    const day = text(row.day);
    return day ? [{ start: new Date(day), all: num(row.endpoints) ?? 0, pqc: num(row.pqc_endpoints) ?? 0 }] : [];
  });
  if (days.length === 0) return <Nothing title="No history yet">The trend starts with the first TLS probe run.</Nothing>;
  const series = (name: string, value: (d: (typeof days)[number]) => number): Timeseries => ({
    name,
    datapoints: days.map((d) => ({
      start: d.start,
      end: new Date(d.start.getTime() + 86_400_000),
      value: value(d),
    })),
  });
  return (
    <TimeseriesChart
      data={[series("With PQC key exchange", (d) => d.pqc), series("All probed endpoints", (d) => d.all)]}
      variant="line"
      height={220}
    >
      <TimeseriesChart.YAxis min={0} label="Endpoints" />
      <TimeseriesChart.Legend position="bottom" />
    </TimeseriesChart>
  );
};

const Actions = () => {
  const { endpoints, config } = useReadiness();
  const actions = nextActions(endpoints, config).slice(0, 5);
  if (actions.length === 0) {
    return (
      <Nothing title={endpoints.length ? "Nothing left to do" : "No endpoints yet"}>
        {endpoints.length ? "Every endpoint earns full points." : "Add endpoints in Settings, or start the TLS probe."}
      </Nothing>
    );
  }
  return (
    <ol style={{ margin: 0, paddingInlineStart: 20, display: "grid", gap: 12 }}>
      {actions.map((a) => (
        <li key={a.title}>
          <Strong>{a.title}</Strong>
          <Paragraph>
            {a.detail} {a.endpoints} {a.endpoints === 1 ? "endpoint" : "endpoints"}
            {a.points > 0 ? `, worth up to ${a.points.toFixed(1)} points.` : "."}
          </Paragraph>
        </li>
      ))}
    </ol>
  );
};

const Worst = () => {
  const { endpoints } = useReadiness();
  const worst = endpoints
    .filter((e) => e.hasEvidence && e.criticality > 1)
    .sort((a, b) => b.criticality - a.criticality || a.score - b.score)
    .slice(0, 8);
  if (worst.length === 0) {
    return <Nothing title="No critical endpoints yet">Set how critical each endpoint is in Settings.</Nothing>;
  }
  return <EndpointTable endpoints={worst} />;
};
