import { Button } from "@dynatrace/strato-components/buttons";
import { MessageContainer, ProgressCircle } from "@dynatrace/strato-components/content";
import { Flex, PageLayout } from "@dynatrace/strato-components/layouts";
import { ToastContainer } from "@dynatrace/strato-components/notifications";
import React from "react";
import { Route, Routes } from "react-router-dom";
import { Header } from "./components/Header";
import { Certificates } from "./pages/Certificates";
import { DataSources } from "./pages/DataSources";
import { Endpoints } from "./pages/Endpoints";
import { Guide } from "./pages/Guide";
import { Libraries } from "./pages/Libraries";
import { Settings } from "./pages/Settings";
import { Summary } from "./pages/Summary";
import { AppStateProvider, useAppState } from "./state/AppState";

export const App = () => (
  <AppStateProvider>
    <PageLayout>
      <PageLayout.Header>
        <Header />
      </PageLayout.Header>
      <PageLayout.Content>
        <Body />
      </PageLayout.Content>
    </PageLayout>
    <ToastContainer />
  </AppStateProvider>
);

const Body = () => {
  const { ready, demo, setDemo } = useAppState();
  if (!ready) {
    return (
      <Flex justifyContent="center" padding={48}>
        <ProgressCircle aria-label="Loading the app" />
      </Flex>
    );
  }
  return (
    // Remounting on a mode change keeps demo data and live data apart.
    <Flex key={demo ? "demo" : "live"} flexDirection="column" gap={16} padding={24}>
      {demo && (
        <MessageContainer variant="primary">
          <MessageContainer.Title>Demo mode: this is sample data</MessageContainer.Title>
          <MessageContainer.Description>
            You are looking at a fictional bank, not your environment. Changes you make here are not saved.
          </MessageContainer.Description>
          <MessageContainer.Actions>
            <Button onClick={() => setDemo(false)}>Show my data</Button>
          </MessageContainer.Actions>
        </MessageContainer>
      )}
      <Routes>
        <Route path="/" element={<Summary />} />
        <Route path="/endpoints" element={<Endpoints />} />
        <Route path="/certificates" element={<Certificates />} />
        <Route path="/libraries" element={<Libraries />} />
        <Route path="/sources" element={<DataSources />} />
        <Route path="/guide" element={<Guide />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="*" element={<Summary />} />
      </Routes>
    </Flex>
  );
};
