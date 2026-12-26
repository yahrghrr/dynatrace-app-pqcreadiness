import { Button } from "@dynatrace/strato-components/buttons";
import { MessageContainer } from "@dynatrace/strato-components/content";
import { FormField, Label, NumberInputV2 as NumberInput, Select, SelectContent, SelectOption, TextArea, TextInput } from "@dynatrace/strato-components/forms";
import { Flex, Surface } from "@dynatrace/strato-components/layouts";
import { showToast } from "@dynatrace/strato-components/notifications";
import { Heading, Paragraph, Text } from "@dynatrace/strato-components/typography";
import React, { useState } from "react";
import { CRITICALITY, grid, PageHeader } from "../components/common";
import { configProblem, DEFAULT_CONFIG, isEndpoint } from "../model/config";
import { PART_LABELS, PART_NAMES } from "../model/scoring";
import type { AppConfig, Criticality } from "../model/types";
import { useAppState } from "../state/AppState";
import { messageOf } from "../state/grail";

export const Settings = () => {
  const { config, saveConfig, canSaveConfig, demo } = useAppState();
  const [draft, setDraft] = useState<AppConfig>(config);
  const [paste, setPaste] = useState("");
  const [saving, setSaving] = useState(false);
  const problem = configProblem(draft);
  const changed = JSON.stringify(draft) !== JSON.stringify(config);
  const total = PART_NAMES.reduce((sum, part) => sum + draft.weights[part], 0);

  const save = async () => {
    setSaving(true);
    try {
      await saveConfig(draft);
      showToast({ type: "success", title: demo ? "Applied until demo mode ends" : "Settings saved for everyone" });
    } catch (error) {
      showToast({ type: "critical", title: "Settings were not saved", message: messageOf(error) });
    } finally {
      setSaving(false);
    }
  };

  const pasted = paste.split(/[\s,;]+/).map((v) => v.trim().toLowerCase()).filter(Boolean)
    .map((v) => (/:\d+$/.test(v) ? v : `${v}:443`));
  const invalid = pasted.filter((v) => !isEndpoint(v));
  const add = () => {
    const known = new Set(draft.endpoints.map((e) => e.endpoint));
    const criticality: Criticality = 2;
    const fresh = [...new Set(pasted)].filter((v) => !known.has(v));
    setDraft({
      ...draft,
      endpoints: [...draft.endpoints, ...fresh.map((endpoint) => ({ endpoint, criticality }))],
    });
    setPaste("");
  };

  const field = (label: string, value: number, onChange: (v: number) => void) => (
    <FormField key={label}>
      <Label>{label}</Label>
      <NumberInput value={value} min={0} max={100} onChange={(v) => onChange(v ?? 0)} />
    </FormField>
  );

  return (
    <>
      <PageHeader title="Settings">
        These settings shape the score for everyone who uses the app. The defaults are a starting point, not an industry standard.
      </PageHeader>
      {!canSaveConfig && (
        <MessageContainer variant="primary">
          <MessageContainer.Title>You can look, but not save</MessageContainer.Title>
          <MessageContainer.Description>
            Saving needs the app-settings:objects:write permission for this app. Ask your Dynatrace administrator.
          </MessageContainer.Description>
        </MessageContainer>
      )}
      <Section title="Weights" text={`Points each part can earn. They must add up to 100. Now: ${total}.`}>
        <div style={grid(160)}>
          {PART_NAMES.map((part) =>
            field(PART_LABELS[part], draft.weights[part], (v) => setDraft({ ...draft, weights: { ...draft.weights, [part]: v } }))
          )}
        </div>
      </Section>
      <Section title="Bands and coverage" text="The lowest score in each band, and how many endpoints need evidence.">
        <div style={grid(160)}>
          {field("In progress from", draft.bands.inProgress, (v) => setDraft({ ...draft, bands: { ...draft.bands, inProgress: v } }))}
          {field("Largely ready from", draft.bands.largelyReady, (v) => setDraft({ ...draft, bands: { ...draft.bands, largelyReady: v } }))}
          {field("Ready from", draft.bands.ready, (v) => setDraft({ ...draft, bands: { ...draft.bands, ready: v } }))}
          {field("Coverage to show a score (%)", draft.minCoverage, (v) => setDraft({ ...draft, minCoverage: v }))}
          {field("Coverage for Ready (%)", draft.readyCoverage, (v) => setDraft({ ...draft, readyCoverage: v }))}
        </div>
      </Section>
      <Section
        title="Endpoints"
        text="List up to 100 endpoints you care about. Ones that send no evidence lower the coverage, so nothing is missed silently. Endpoints found by other sources count as low criticality."
      >
        <FormField>
          <Label>Add endpoints, one per line. Port 443 is assumed.</Label>
          <TextArea value={paste} onChange={setPaste} rows={3} width="full" placeholder="shop.example.com" />
        </FormField>
        {invalid.length > 0 && <Text>Not a host or host:port: {invalid.slice(0, 3).join(", ")}</Text>}
        <Flex>
          <Button onClick={add} disabled={pasted.length === 0 || invalid.length > 0}>Add</Button>
        </Flex>
        {draft.endpoints.map((item) => (
          <Flex key={item.endpoint} gap={8} alignItems="center" flexWrap="wrap">
            <Text style={{ flex: "1 1 220px", overflowWrap: "anywhere" }}>{item.endpoint}</Text>
            <Select<Criticality>
              value={item.criticality}
              onChange={(v) =>
                v &&
                setDraft({
                  ...draft,
                  endpoints: draft.endpoints.map((e) => (e.endpoint === item.endpoint ? { ...e, criticality: v } : e)),
                })
              }
              aria-label={`Criticality of ${item.endpoint}`}
            >
              <SelectContent>
                {([1, 2, 3] as const).map((level) => (
                  <SelectOption key={level} value={level}>{CRITICALITY[level]}</SelectOption>
                ))}
              </SelectContent>
            </Select>
            <Button
              size="condensed"
              aria-label={`Remove ${item.endpoint}`}
              onClick={() => setDraft({ ...draft, endpoints: draft.endpoints.filter((e) => e.endpoint !== item.endpoint) })}
            >
              Remove
            </Button>
          </Flex>
        ))}
      </Section>
      <Section title="Library versions" text="The lowest version of each library that supports ML-KEM.">
        {draft.libraries.map((library, index) => (
          <Flex key={library.name} gap={8} alignItems="center">
            <Text style={{ minWidth: 120 }}>{library.name}</Text>
            <TextInput
              value={library.minVersion}
              aria-label={`Lowest version of ${library.name}`}
              onChange={(minVersion) =>
                setDraft({ ...draft, libraries: draft.libraries.map((l, i) => (i === index ? { ...l, minVersion } : l)) })
              }
            />
          </Flex>
        ))}
      </Section>
      {problem && changed && (
        <MessageContainer variant="critical">
          <MessageContainer.Title>Fix this before saving</MessageContainer.Title>
          <MessageContainer.Description>{problem}</MessageContainer.Description>
        </MessageContainer>
      )}
      <Flex gap={8}>
        <Button
          variant="accent"
          color="primary"
          loading={saving}
          disabled={!canSaveConfig || !changed || problem !== null || saving}
          onClick={() => void save()}
        >
          {demo ? "Apply to this demo" : "Save for everyone"}
        </Button>
        <Button disabled={!changed || saving} onClick={() => setDraft(config)}>Discard changes</Button>
        <Button disabled={saving} onClick={() => setDraft({ ...DEFAULT_CONFIG, endpoints: draft.endpoints })}>
          Use default scoring
        </Button>
      </Flex>
    </>
  );
};

const Section = ({ title, text, children }: React.PropsWithChildren<{ title: string; text: string }>) => (
  <Surface as="section" aria-label={title} padding={16}>
    <Flex flexDirection="column" gap={12}>
      <Heading level={2} style={{ fontSize: 16, lineHeight: "24px" }}>{title}</Heading>
      <Paragraph>{text}</Paragraph>
      {children}
    </Flex>
  </Surface>
);
