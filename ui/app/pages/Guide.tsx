import { Button } from "@dynatrace/strato-components/buttons";
import { Accordion, CodeSnippet } from "@dynatrace/strato-components/content";
import { Flex } from "@dynatrace/strato-components/layouts";
import { ExternalLink, Link, Strong, Text } from "@dynatrace/strato-components/typography";
import React, { useState, type PropsWithChildren } from "react";
import { Link as RouterLink } from "react-router-dom";
import { PageHeader, Status } from "../components/common";
import type { QueryId } from "../model/types";
import { useAppState } from "../state/AppState";
import { messageOf, runDql } from "../state/grail";

const REPO = "https://github.com/yahrghrr/dynatrace-app-pqcreadiness/tree/main/probe";
const DOCS = "https://docs.dynatrace.com/latest";

const NGINX = `log_format pqc escape=json
  '{"time":"$time_iso8601","server_name":"$server_name",'
  '"server_port":"$server_port","status":"$status",'
  '"ssl_protocol":"$ssl_protocol","ssl_cipher":"$ssl_cipher",'
  '"ssl_curve":"$ssl_curve"}';

access_log /var/log/nginx/pqc.log pqc;`;

// eslint-disable-next-line noSecrets/no-secrets -- placeholders, not a token
const PROBE = `export DT_LOGS_URL="https://<your-environment-id>.live.dynatrace.com/api/v2/logs/ingest"
export DT_LOGS_TOKEN="<access token with the logs.ingest scope>"

docker build -t pqc-probe probe/
docker run --rm -e DT_LOGS_URL -e DT_LOGS_TOKEN pqc-probe \\
  shop.example.com api.example.com:8443`;

export const Guide = () => (
  <>
    <PageHeader title="Guide">
      Go from no data to your first score. The TLS probe alone is enough to start; every other source adds detail.
    </PageHeader>
    <Accordion multiple defaultExpanded={["start", "probe"]}>
      <Track id="start" title="1. Start here: choose your endpoints">
        <Step title="List what matters">
          Open <Link as={RouterLink} to="/settings">Settings</Link> and add the endpoints that carry sensitive data.
          Data that must stay secret for years comes first, because traffic recorded today can be decrypted later.
        </Step>
        <Step title="Set how critical each one is">
          High counts three times as much as low in the score.
        </Step>
      </Track>
      <Track id="probe" title="2. TLS probe: the key evidence" check="probe">
        <Step title="Why you need it">
          Dynatrace does not record the key exchange group itself. The probe makes one handshake per endpoint, offers PQC and
          classical groups, and sends the result to Dynatrace as a log record. It sends no request to your application.
        </Step>
        <Step title="Run it once">
          Get it from <ExternalLink href={REPO}>the probe folder</ExternalLink>. It needs OpenSSL 3.5 or later, which the container includes.
          <Snippet>{PROBE}</Snippet>
        </Step>
        <Step title="Run it on a schedule">
          Once an hour is plenty. The folder has a Kubernetes CronJob. Run it from inside your network to reach internal
          endpoints. Logs you send count toward your Dynatrace consumption: one small record per endpoint per run.
        </Step>
        <Step title="Keep the results in their own bucket">
          In an environment with many logs, searching all of them for probe results is slow and adds to your consumption. In
          OpenPipeline, route logs where log.source is pqc-probe to a bucket such as pqc_probe. Then add this line under the
          first line of the two TLS probe queries, in edit mode:
          <Snippet>{'| filter dt.system.bucket == "pqc_probe"'}</Snippet>
        </Step>
      </Track>
      <Track id="synthetics" title="3. Synthetics: certificates from the outside" check="synthetics">
        <Step title="Create an HTTP monitor for each important address">
          In the Synthetic app, choose Create monitor, then HTTP. Use the full https:// address, so that the monitor makes a TLS handshake.
        </Step>
        <Step title="Choose locations and frequency">
          One public location near your users is enough. Use a private location for internal addresses. Every 60 minutes is
          enough for certificates; run more often only if you also watch availability.
        </Step>
        <Step title="Turn on certificate checks">
          Set the monitor to alert on certificate expiry. Monitors report the certificate&apos;s signature algorithm and expiry,
          but not the key exchange group. <ExternalLink href={`${DOCS}/reference/semantic-dictionary/synthetic/http`}>See the fields</ExternalLink>.
        </Step>
      </Track>
      <Track id="logs" title="4. Web server logs: what real clients use" check="proxyLogs">
        <Step title="Log the group in nginx">
          Add this format. Use a recent nginx: older builds log a code such as 0x11ec, which the app also understands.
          <Snippet>{NGINX}</Snippet>
        </Step>
        <Step title="Send the file to Dynatrace">
          OneAgent finds most nginx logs by itself. If this file does not appear, add its path as a custom log source.
        </Step>
      </Track>
      <Track id="aws" title="5. AWS CloudTrail: calls to AWS" check="cloudTrail">
        <Step title="Send CloudTrail to Dynatrace">
          Many CloudTrail events have a tlsDetails block with the TLS version, and for some services the key exchange group.
          Services that leave the group out show as unknown. <ExternalLink href={`${DOCS}/ingest/amazon-web-services/ingest-telemetry`}>Send AWS logs</ExternalLink>.
        </Step>
        <Step title="Check it with your own logs">
          This query follows AWS&apos;s published format, and has not been tried on real CloudTrail logs yet. If nothing shows, open the DQL
          on the Data sources page and adjust it in edit mode.
        </Step>
      </Track>
      <Track id="oneagent" title="6. OneAgent: hosts and libraries" check="technologies">
        <Step title="Install OneAgent on the hosts that handle TLS">
          It reports processes, the ports they listen on, and runtimes such as Go, Java and Node.js.
        </Step>
        <Step title="Expect some gaps">
          Some versions are not reported. Those libraries stay unknown until a PQC handshake proves support.
        </Step>
      </Track>
      <Track id="configure" title="7. Configure the app">
        <Step title="Give people access">
          Everyone needs read access to the data the app queries. To save shared queries or score settings, a person also needs
          app-settings:objects:write for this app.
        </Step>
        <Step title="Tune the score">
          <Link as={RouterLink} to="/settings">Settings</Link> holds the weights, bands, coverage limits and library versions.
        </Step>
        <Step title="See or change any query">
          Select DQL at the bottom right of a widget to see its query. Turn on Edit in the header to change it, preview the
          result and save it for you or for everyone.
        </Step>
      </Track>
    </Accordion>
  </>
);

const Snippet = ({ children }: { children: string }) => (
  <div style={{ marginTop: 8 }}>
    <CodeSnippet>
      <CodeSnippet.ActionsMenu>
        <CodeSnippet.Copy />
      </CodeSnippet.ActionsMenu>
      {children}
    </CodeSnippet>
  </div>
);

const Step = ({ title, children }: PropsWithChildren<{ title: string }>) => (
  <li>
    <Strong>{title}</Strong>
    <div>{children}</div>
  </li>
);

const Track = ({ id, title, check, children }: PropsWithChildren<{ id: string; title: string; check?: QueryId }>) => (
  <Accordion.Section id={id}>
    <Accordion.SectionLabel>{title}</Accordion.SectionLabel>
    <Accordion.SectionContent>
      <Flex flexDirection="column" gap={16}>
        <ol style={{ margin: 0, paddingInlineStart: 20, display: "grid", gap: 16, maxWidth: 820 }}>{children}</ol>
        {check && <Check id={check} />}
      </Flex>
    </Accordion.SectionContent>
  </Accordion.Section>
);

const Check = ({ id }: { id: QueryId }) => {
  const { demo, queryFor, refresh } = useAppState();
  const [state, setState] = useState<{ busy?: boolean; ok?: boolean; message?: string }>({});
  const check = async () => {
    setState({ busy: true });
    try {
      const { rows } = await runDql(queryFor(id).dql);
      setState(
        rows.length
          ? { ok: true, message: `Working: ${rows.length} ${rows.length === 1 ? "record" : "records"} found.` }
          : { ok: false, message: "Nothing has arrived yet. New data can take a few minutes." }
      );
      if (rows.length) refresh([id]);
    } catch (error) {
      setState({ ok: false, message: messageOf(error) });
    }
  };
  return (
    <Flex gap={12} alignItems="center" flexWrap="wrap" role="status">
      <Button variant="emphasized" loading={state.busy} disabled={demo || state.busy} onClick={() => void check()}>
        Check now
      </Button>
      {demo ? (
        <Text>Turn off demo mode to check your own data.</Text>
      ) : (
        state.message && <Status status={state.ok ? "ideal" : "warning"} label={state.message} />
      )}
    </Flex>
  );
};
