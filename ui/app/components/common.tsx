import { EmptyState, HealthIndicator } from "@dynatrace/strato-components/content";
import { Flex } from "@dynatrace/strato-components/layouts";
import { Heading, Paragraph } from "@dynatrace/strato-components/typography";
import React, { type PropsWithChildren } from "react";
import type { Band, PartResult, Verdict } from "../model/types";

type Status = "ideal" | "good" | "neutral" | "warning" | "critical";

const VERDICT: Record<Verdict, { status: Status; label: string }> = {
  pass: { status: "ideal", label: "Ready" },
  partial: { status: "warning", label: "Partly" },
  fail: { status: "critical", label: "Not ready" },
  unknown: { status: "neutral", label: "Unknown" },
};

export const BAND_STATUS: Record<Band, Status> = {
  "At risk": "critical",
  "In progress": "warning",
  "Largely ready": "good",
  Ready: "ideal",
};

export const Status = ({ status, label }: { status: Status; label: string }) => (
  <HealthIndicator status={status} visual="icon">
    <HealthIndicator.Label>{label}</HealthIndicator.Label>
  </HealthIndicator>
);

export const VerdictLabel = ({ result }: { result: PartResult }) => (
  <span title={result.reason}>
    <Status {...VERDICT[result.verdict]} />
  </span>
);

export const CRITICALITY = { 1: "Low", 2: "Medium", 3: "High" } as const;

export const PageHeader = ({ title, children }: PropsWithChildren<{ title: string }>) => (
  <Flex flexDirection="column" gap={4}>
    <Heading level={1}>{title}</Heading>
    <Paragraph>{children}</Paragraph>
  </Flex>
);

export const Nothing = ({ title, children }: PropsWithChildren<{ title: string }>) => (
  <EmptyState size="small">
    <EmptyState.Title>{title}</EmptyState.Title>
    <EmptyState.Details>{children}</EmptyState.Details>
  </EmptyState>
);

export function formatDate(iso: string | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

/** Rounds down, so 89.9 never shows as 90 while sitting in the lower band. */
export const wholeScore = (score: number) => Math.floor(score + 1e-9);

export const grid = (min: number): React.CSSProperties => ({
  display: "grid",
  gap: 16,
  gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, ${min}px), 1fr))`,
});
