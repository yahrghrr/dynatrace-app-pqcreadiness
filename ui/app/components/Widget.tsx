import { Button } from "@dynatrace/strato-components/buttons";
import { Chip, MessageContainer, SkeletonText } from "@dynatrace/strato-components/content";
import { Flex, Surface } from "@dynatrace/strato-components/layouts";
import { Heading, Text } from "@dynatrace/strato-components/typography";
import { CodeIcon, EditIcon } from "@dynatrace/strato-icons";
import React, { useState, type PropsWithChildren } from "react";
import type { QueryId } from "../model/types";
import { QUERIES } from "../model/queries";
import { useAppState, useQueries } from "../state/AppState";
import { DqlSheet } from "./DqlSheet";

interface WidgetProps {
  title: string;
  description?: string;
  /** Every query behind this widget. The DQL button shows all of them. */
  queries: readonly QueryId[];
  style?: React.CSSProperties;
}

/** The one frame every data widget uses, so every widget has its DQL button. */
export const Widget = ({ title, description, queries, style, children }: PropsWithChildren<WidgetProps>) => {
  const { editing, queryFor } = useAppState();
  const { loading, errors, notices } = useQueries(queries);
  const [open, setOpen] = useState(false);
  const modified = queries.filter((id) => queryFor(id).origin !== "built-in");
  const allFailed = errors.length === queries.length;

  const body = loading ? <SkeletonText lines={4} aria-label={`Loading ${title}`} /> : allFailed ? null : children;

  return (
    <Surface as="section" aria-label={title} padding={16} style={{ minWidth: 0, height: "100%", boxSizing: "border-box", ...style }}>
      <Flex flexDirection="column" gap={12} style={{ height: "100%" }}>
        <Flex flexDirection="column" gap={4}>
          <Heading level={2} style={{ fontSize: 16, lineHeight: "24px" }}>{title}</Heading>
          {description && <Text textStyle="small">{description}</Text>}
        </Flex>
        {errors.length > 0 && !loading && (
          <MessageContainer variant="critical">
            <MessageContainer.Title>
              {allFailed ? "This data could not be loaded" : "Some data could not be loaded"}
            </MessageContainer.Title>
            <MessageContainer.Description>
              {[...new Set(errors.map((e) => e.message))].map((message) => (
                <div key={message}>
                  {allFailed && new Set(errors.map((e) => e.message)).size === 1
                    ? message
                    : `${message} (${errors.filter((e) => e.message === message).map((e) => QUERIES[e.id].title).join(", ")})`}
                </div>
              ))}
            </MessageContainer.Description>
          </MessageContainer>
        )}
        <div style={{ flex: 1, minWidth: 0 }}>{body}</div>
        <Flex justifyContent="space-between" alignItems="center" gap={8}>
          <Text textStyle="small">{notices.length > 0 ? `This result may be incomplete. ${notices[0]}` : ""}</Text>
          <Flex alignItems="center" gap={8} style={{ marginLeft: "auto", flexShrink: 0 }}>
            {modified.length > 0 && <Chip color="warning">Modified</Chip>}
            <Button
              size="condensed"
              variant={editing ? "accent" : "default"}
              onClick={() => setOpen(true)}
              style={{ flexShrink: 0 }}
              aria-label={`${editing ? "Edit" : "Show"} the DQL for ${title}`}
            >
              <Button.Prefix>{editing ? <EditIcon /> : <CodeIcon />}</Button.Prefix>
              {editing ? "Edit DQL" : "DQL"}
            </Button>
          </Flex>
        </Flex>
      </Flex>
      {open && (
        <DqlSheet title={title} queries={queries} onClose={() => setOpen(false)}>
          {children}
        </DqlSheet>
      )}
    </Surface>
  );
};
