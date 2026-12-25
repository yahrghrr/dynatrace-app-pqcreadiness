import {
  isErrorEnvelopeError,
  queryExecutionClient,
  type QueryResult,
} from "@dynatrace-sdk/client-query";
import type { Row } from "../model/types";

export interface QueryOutcome {
  rows: Row[];
  /** Notes from Grail the reader should know, such as a scan limit being hit. */
  notices: string[];
}

/** Keeps one widget from scanning, and billing, an unbounded amount of data. */
export const SCAN_LIMIT_GB = 10;
const TIMEOUT_MS = 90_000;

export async function runDql(query: string, signal?: AbortSignal): Promise<QueryOutcome> {
  const deadline = Date.now() + TIMEOUT_MS;
  try {
    const start = await queryExecutionClient.queryExecute({
      body: {
        query,
        maxResultRecords: 5000,
        defaultScanLimitGbytes: SCAN_LIMIT_GB,
        requestTimeoutMilliseconds: 20_000,
      },
      abortSignal: signal,
    });
    let state: string = start.state;
    let result: QueryResult | undefined = start.result;
    while (state === "RUNNING" || state === "NOT_STARTED") {
      if (!start.requestToken || Date.now() > deadline) {
        throw new Error("The query took too long. Shorten its timeframe and try again.");
      }
      const poll = await queryExecutionClient.queryPoll({
        requestToken: start.requestToken,
        requestTimeoutMilliseconds: 20_000,
        abortSignal: signal,
      });
      state = poll.state;
      result = poll.result;
    }
    if (state !== "SUCCEEDED" || !result) {
      throw new Error(`The query ended with state ${state}.`);
    }
    return {
      rows: result.records.filter((r): r is NonNullable<typeof r> => r !== null),
      notices: (result.metadata.grail?.notifications ?? [])
        .filter((n) => n.severity === "WARNING" || n.severity === "ERROR")
        .flatMap((n) => (n.message ? [n.message] : []))
        .map((message) =>
          /gigabytes of data were scanned/i.test(message)
            ? `The query stopped at its ${SCAN_LIMIT_GB} GB scan limit. The guide shows how to keep probe results in their own bucket.`
            : message
        ),
    };
  } catch (error) {
    throw new Error(messageOf(error), { cause: error });
  }
}

export function messageOf(error: unknown): string {
  if (isErrorEnvelopeError(error)) {
    const details = error.body?.error?.details;
    return details?.errorMessage ?? error.body?.error?.message ?? error.message;
  }
  return error instanceof Error ? error.message : String(error);
}
