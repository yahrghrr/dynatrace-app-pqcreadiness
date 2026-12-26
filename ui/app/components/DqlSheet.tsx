import { Button, IntentButton } from "@dynatrace/strato-components/buttons";
import { Chip, CodeSnippet, MessageContainer } from "@dynatrace/strato-components/content";
import { DQLEditor } from "@dynatrace/strato-components/editors";
import { Flex, Surface } from "@dynatrace/strato-components/layouts";
import { Tab, Tabs } from "@dynatrace/strato-components/navigation";
import { showToast } from "@dynatrace/strato-components/notifications";
import { Sheet } from "@dynatrace/strato-components/overlays";
import { Paragraph, Text } from "@dynatrace/strato-components/typography";
import React, { useRef, useState, type PropsWithChildren } from "react";
import { checkColumns, MAX_SHARED_LENGTH, type ColumnCheck, type Origin } from "../model/overrides";
import { fingerprint, QUERIES } from "../model/queries";
import type { QueryId, Row } from "../model/types";
import { PreviewProvider, useAppState } from "../state/AppState";
import { messageOf, runDql } from "../state/grail";
import { WIDGETS_BY_QUERY } from "./widgets";

const ORIGIN_LABEL: Record<Origin, string> = {
  "built-in": "Built-in query",
  shared: "Edited, shared with everyone",
  personal: "Edited, only for you",
  session: "Edited, until demo mode ends",
};

interface DqlSheetProps {
  title: string;
  queries: readonly QueryId[];
  onClose: () => void;
}

export const DqlSheet = ({ title, queries, onClose, children }: PropsWithChildren<DqlSheetProps>) => {
  const { editing } = useAppState();
  const pane = (id: QueryId) =>
    editing ? <EditPane key={id} id={id}>{children}</EditPane> : <ViewPane key={id} id={id} />;
  return (
    <Sheet title={`DQL: ${title}`} show onDismiss={onClose} actions={<Button onClick={onClose}>Close</Button>}>
      <Flex flexDirection="column" gap={16} padding={16}>
        {queries.length > 1 ? (
          <>
            <Text>This widget combines {queries.length} queries.</Text>
            <Tabs>
              {queries.map((id) => (
                <Tab key={id} title={QUERIES[id].title}>{pane(id)}</Tab>
              ))}
            </Tabs>
          </>
        ) : (
          pane(queries[0])
        )}
      </Flex>
    </Sheet>
  );
};

const OriginNote = ({ id }: { id: QueryId }) => {
  const { queryFor, results, demo } = useAppState();
  const { origin, outdated } = queryFor(id);
  const ranAt = results[id]?.ranAt;
  return (
    <Flex flexDirection="column" gap={8}>
      <Paragraph>{QUERIES[id].description}</Paragraph>
      <Flex gap={8} alignItems="center" flexWrap="wrap">
        <Chip color={origin === "built-in" ? "neutral" : "warning"}>{ORIGIN_LABEL[origin]}</Chip>
        <Text textStyle="small">
          {demo
            ? "Demo mode shows sample data. This is the query that runs on live data."
            : ranAt
              ? `Last run at ${new Date(ranAt).toLocaleTimeString()}`
              : "Not run yet"}
        </Text>
      </Flex>
      {outdated && (
        <MessageContainer variant="warning">
          <MessageContainer.Title>A newer built-in query exists</MessageContainer.Title>
          <MessageContainer.Description>
            The app was updated after this edit was saved. Reset the query to use the new version.
          </MessageContainer.Description>
        </MessageContainer>
      )}
    </Flex>
  );
};

const ViewPane = ({ id }: { id: QueryId }) => {
  const { queryFor } = useAppState();
  const { dql } = queryFor(id);
  return (
    <Flex flexDirection="column" gap={16} paddingTop={12}>
      <OriginNote id={id} />
      <CodeSnippet language="dql" aria-label={QUERIES[id].title}>
        <CodeSnippet.ActionsMenu>
          <CodeSnippet.Copy />
        </CodeSnippet.ActionsMenu>
        {dql}
      </CodeSnippet>
      <Flex>
        <IntentButton options={{ recommendedAppId: "dynatrace.notebooks", recommendedIntentId: "view-query" }} payload={{ "dt.query": dql }}>Open with…</IntentButton>
      </Flex>
      <Text textStyle="small">To change this query, close this panel and turn on Edit in the header.</Text>
    </Flex>
  );
};

const EditPane = ({ id, children }: PropsWithChildren<{ id: QueryId }>) => {
  const { queryFor, demo, canShareQueries, hasShared, saveQuery, resetQuery, results } = useAppState();
  const active = queryFor(id);
  const [draft, setDraft] = useState(active.dql);
  const [preview, setPreview] = useState<{ dql: string; rows: Row[]; check: ColumnCheck } | null>(null);
  const [busy, setBusy] = useState<"preview" | "save" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const pane = useRef<HTMLDivElement>(null);
  const tested = preview?.dql === draft && preview.check.ok;
  const changed = draft.trim() !== active.dql.trim();
  const tooLongToShare = draft.length > MAX_SHARED_LENGTH;
  const others = WIDGETS_BY_QUERY[id];

  const runPreview = async () => {
    setBusy("preview");
    setError(null);
    try {
      const rows = demo ? (results[id]?.rows ?? []) : (await runDql(draft)).rows;
      setPreview({ dql: draft, rows, check: checkColumns(id, rows) });
    } catch (e) {
      setPreview(null);
      setError(messageOf(e));
    } finally {
      setBusy(null);
    }
  };

  const change = async (action: () => Promise<void>, done: string) => {
    setBusy("save");
    setError(null);
    try {
      await action();
      showToast({ type: "success", title: done });
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(null);
    }
  };
  const save = (scope: "personal" | "shared") =>
    change(
      () => saveQuery(id, { dql: draft, basedOn: fingerprint(QUERIES[id].dql) }, scope),
      demo ? "Saved until demo mode ends" : scope === "shared" ? "Saved for everyone" : "Saved for you"
    );
  const reset = (scope: "personal" | "shared") =>
    change(async () => {
      await resetQuery(id, scope);
      setDraft(QUERIES[id].dql);
      setPreview(null);
      // The button that was pressed goes away, so keep the keyboard focus in the panel.
      pane.current?.focus();
    }, "Query reset");

  return (
    <Flex ref={pane} tabIndex={-1} flexDirection="column" gap={16} paddingTop={12} style={{ outline: "none" }}>
      <OriginNote id={id} />
      {others.length > 1 && (
        <Text textStyle="small">These widgets share this query, so saving changes all of them: {others.join(", ")}.</Text>
      )}
      <DQLEditor value={draft} onChange={setDraft} lineWrap aria-label={`Edit ${QUERIES[id].title}`} />
      <Text textStyle="small">The query must return these columns: {QUERIES[id].columns.join(", ")}.</Text>
      <Flex gap={8} flexWrap="wrap">
        <Button variant="emphasized" loading={busy === "preview"} disabled={busy !== null} onClick={() => void runPreview()}>
          Run preview
        </Button>
        <Button
          variant="accent"
          color="primary"
          disabled={!tested || !changed || busy !== null}
          onClick={() => void save("personal")}
        >
          {demo ? "Save for this demo" : "Save for me"}
        </Button>
        {!demo && (
          <Button
            disabled={!tested || (!changed && active.origin !== "personal") || !canShareQueries || tooLongToShare || busy !== null}
            onClick={() => void save("shared")}
          >
            Save for everyone
          </Button>
        )}
        {(active.origin === "personal" || active.origin === "session") && (
          <Button disabled={busy !== null} onClick={() => void reset("personal")}>
            {demo ? "Reset" : "Reset mine"}
          </Button>
        )}
        {hasShared(id) && canShareQueries && (
          <Button color="critical" disabled={busy !== null} onClick={() => void reset("shared")}>
            Reset for everyone
          </Button>
        )}
      </Flex>
      {!demo && !canShareQueries && (
        <Text textStyle="small">
          You can save for yourself. Saving for everyone needs write access to this app's settings.
        </Text>
      )}
      {!demo && canShareQueries && tooLongToShare && (
        <Text textStyle="small">
          Only queries up to {MAX_SHARED_LENGTH} characters can be saved for everyone. This one has {draft.length}.
        </Text>
      )}
      {changed && !tested && !error && !preview && <Text textStyle="small">Run a preview before you save.</Text>}
      {error && (
        <MessageContainer variant="critical">
          <MessageContainer.Title>That did not work</MessageContainer.Title>
          <MessageContainer.Description>{error}</MessageContainer.Description>
        </MessageContainer>
      )}
      {preview && preview.check.missing.length > 0 && (
        <MessageContainer variant="critical">
          <MessageContainer.Title>Columns are missing</MessageContainer.Title>
          <MessageContainer.Description>
            Add {preview.check.missing.join(", ")} to the result. The query can't be saved without them.
          </MessageContainer.Description>
        </MessageContainer>
      )}
      {preview?.check.empty && (
        <MessageContainer variant="warning">
          <MessageContainer.Title>The query returned no rows</MessageContainer.Title>
          <MessageContainer.Description>
            You can save it, but the app could not check its columns.
          </MessageContainer.Description>
        </MessageContainer>
      )}
      {preview?.check.ok && (
        <Surface padding={16}>
          <Flex flexDirection="column" gap={8}>
            <Text textStyle="base-emphasized">
              {demo
                ? "Preview with sample data. Demo mode does not run your query."
                : preview.dql === draft
                  ? `Preview: ${preview.rows.length} rows`
                  : "Preview of an earlier version. Run it again."}
            </Text>
            <PreviewProvider value={{ [id]: preview.rows }}>{children}</PreviewProvider>
          </Flex>
        </Surface>
      )}
    </Flex>
  );
};
