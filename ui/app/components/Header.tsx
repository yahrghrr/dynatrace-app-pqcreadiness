import { Button } from "@dynatrace/strato-components/buttons";
import { Switch } from "@dynatrace/strato-components/forms";
import { AppHeader, Flex } from "@dynatrace/strato-components/layouts";
import { RefreshIcon } from "@dynatrace/strato-icons";
import React from "react";
import { Link, useLocation } from "react-router-dom";
import { useAppState } from "../state/AppState";

const PAGES = [
  ["/", "Summary"],
  ["/endpoints", "Endpoints"],
  ["/certificates", "Certificates"],
  ["/libraries", "Libraries"],
  ["/sources", "Data sources"],
  ["/guide", "Guide"],
  ["/settings", "Settings"],
] as const;

export const Header = () => {
  const { pathname } = useLocation();
  const { demo, setDemo, editing, setEditing, refresh } = useAppState();
  return (
    <AppHeader>
      <AppHeader.Navigation>
        <AppHeader.Logo as={Link} to="/" />
        {PAGES.map(([to, label]) => (
          <AppHeader.NavigationItem key={to} as={Link} to={to} isSelected={pathname === to}>
            {label}
          </AppHeader.NavigationItem>
        ))}
      </AppHeader.Navigation>
      <AppHeader.ActionItems>
        <Flex alignItems="center" gap={16}>
          <Switch value={demo} onChange={setDemo}>Demo</Switch>
          <Switch value={editing} onChange={setEditing}>Edit</Switch>
          <Button onClick={() => refresh()} disabled={demo} aria-label="Refresh all data">
            <RefreshIcon />
          </Button>
        </Flex>
      </AppHeader.ActionItems>
    </AppHeader>
  );
};
