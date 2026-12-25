import { showToast } from "@dynatrace/strato-components/notifications";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from "react";
import { DEFAULT_CONFIG } from "../model/config";
import { DEMO_CONFIG, demoRows } from "../model/demo";
import { activeQuery, type ActiveQuery, type SavedQueries, type SavedQuery } from "../model/overrides";
import type { AppConfig, QueryId, Row } from "../model/types";
import { messageOf, runDql } from "./grail";
import {
  canWriteShared,
  CONFIG_SCHEMA,
  deleteSharedQuery,
  loadConfig,
  loadPersonalQueries,
  loadSharedQueries,
  QUERY_SCHEMA,
  saveConfig as storeConfig,
  savePersonalQueries,
  saveSharedQuery,
  type SharedQueries,
} from "./storage";

export interface QueryState {
  status: "idle" | "loading" | "success" | "error";
  rows: Row[];
  notices: string[];
  error?: string;
  ranAt?: number;
}

const IDLE: QueryState = { status: "idle", rows: [], notices: [] };
const DEMO_KEY = "pqc-readiness.demo";

interface AppStateValue {
  ready: boolean;
  demo: boolean;
  setDemo: (on: boolean) => void;
  editing: boolean;
  setEditing: (on: boolean) => void;
  config: AppConfig;
  saveConfig: (config: AppConfig) => Promise<void>;
  canSaveConfig: boolean;
  canShareQueries: boolean;
  queryFor: (id: QueryId) => ActiveQuery;
  /** True when another layer has a shared version of this query. */
  hasShared: (id: QueryId) => boolean;
  saveQuery: (id: QueryId, query: SavedQuery, scope: "personal" | "shared") => Promise<void>;
  resetQuery: (id: QueryId, scope: "personal" | "shared") => Promise<void>;
  results: Partial<Record<QueryId, QueryState>>;
  ensure: (id: QueryId) => void;
  refresh: (ids?: QueryId[]) => void;
}

const Context = createContext<AppStateValue | null>(null);

export function useAppState(): AppStateValue {
  const value = useContext(Context);
  if (!value) throw new Error("useAppState needs an AppStateProvider");
  return value;
}

function without<T extends object, K extends keyof T>(source: T, key: K): Omit<T, K> {
  const copy = { ...source };
  delete copy[key];
  return copy;
}

function readDemoFlag(): boolean {
  try {
    return window.localStorage.getItem(DEMO_KEY) === "on";
  } catch {
    return false;
  }
}

export const AppStateProvider = ({ children }: PropsWithChildren) => {
  const [ready, setReady] = useState(false);
  const [demo, setDemoFlag] = useState(readDemoFlag);
  const [editing, setEditing] = useState(false);
  const [stored, setStored] = useState<Awaited<ReturnType<typeof loadConfig>>>({ value: DEFAULT_CONFIG });
  const [demoConfig, setDemoConfig] = useState(DEMO_CONFIG);
  const [personal, setPersonal] = useState<SavedQueries>({});
  const [shared, setShared] = useState<SharedQueries>({});
  const [session, setSession] = useState<SavedQueries>({});
  const [canShareQueries, setCanShareQueries] = useState(false);
  const [canSaveConfig, setCanSaveConfig] = useState(false);
  const [results, setResults] = useState<Partial<Record<QueryId, QueryState>>>({});
  /** Latest run per query. An older answer that arrives late is dropped. */
  const runs = useRef(new Map<QueryId, AbortController>());

  useEffect(() => {
    const warn = (what: string) => (error: unknown) =>
      showToast({ type: "warning", title: `Could not load ${what}`, message: messageOf(error) });
    void Promise.all([
      loadConfig().then(setStored).catch(warn("the score settings. Using the defaults")),
      loadPersonalQueries().then(setPersonal).catch(warn("your saved queries")),
      loadSharedQueries().then(setShared).catch(warn("the shared queries")),
      canWriteShared(QUERY_SCHEMA).then(setCanShareQueries).catch(() => setCanShareQueries(false)),
      canWriteShared(CONFIG_SCHEMA).then(setCanSaveConfig).catch(() => setCanSaveConfig(false)),
    ]).then(() => setReady(true));
  }, []);

  const sharedValues = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(shared).map(([id, item]) => [id, item?.value])
      ) as SavedQueries,
    [shared]
  );

  const queryFor = useCallback(
    (id: QueryId) =>
      demo ? activeQuery(id, { session }) : activeQuery(id, { personal, shared: sharedValues }),
    [demo, session, personal, sharedValues]
  );

  const run = useCallback((id: QueryId, dql: string) => {
    runs.current.get(id)?.abort();
    const controller = new AbortController();
    runs.current.set(id, controller);
    setResults((r) => ({ ...r, [id]: { ...(r[id] ?? IDLE), status: "loading", error: undefined } }));
    const finish = (state: QueryState) => {
      if (runs.current.get(id) === controller) setResults((r) => ({ ...r, [id]: state }));
    };
    runDql(dql, controller.signal)
      .then(({ rows, notices }) => finish({ status: "success", rows, notices, ranAt: Date.now() }))
      .catch((error: unknown) => finish({ ...IDLE, status: "error", error: messageOf(error), ranAt: Date.now() }));
  }, []);

  const ensure = useCallback(
    (id: QueryId) => {
      if (!ready || demo || runs.current.has(id)) return;
      run(id, queryFor(id).dql);
    },
    [ready, demo, run, queryFor]
  );

  const refresh = useCallback(
    (ids?: QueryId[]) => {
      if (demo) return;
      for (const id of ids ?? [...runs.current.keys()]) run(id, queryFor(id).dql);
    },
    [demo, run, queryFor]
  );

  const demoResults = useMemo(() => {
    const ranAt = Date.now();
    return Object.fromEntries(
      Object.entries(demoRows(ranAt)).map(([id, rows]) => [
        id,
        { status: "success", rows, notices: [], ranAt } satisfies QueryState,
      ])
    ) as Partial<Record<QueryId, QueryState>>;
  }, []);

  const setDemo = useCallback((on: boolean) => {
    setDemoFlag(on);
    setSession({});
    setDemoConfig(DEMO_CONFIG);
    try {
      window.localStorage.setItem(DEMO_KEY, on ? "on" : "off");
    } catch {
      // Storage can be blocked. Demo mode then lasts until the page reloads.
    }
  }, []);

  const saveQuery = useCallback(
    async (id: QueryId, query: SavedQuery, scope: "personal" | "shared") => {
      if (demo) {
        setSession((s) => ({ ...s, [id]: query }));
        return;
      }
      if (scope === "personal") {
        const next = { ...personal, [id]: query };
        await savePersonalQueries(next);
        setPersonal(next);
        run(id, query.dql);
        return;
      }
      await saveSharedQuery(id, query, shared[id]);
      setShared(await loadSharedQueries());
      // The shared version should be what its author now sees.
      if (personal[id]) {
        const rest = without(personal, id);
        await savePersonalQueries(rest);
        setPersonal(rest);
      }
      run(id, query.dql);
    },
    [demo, personal, shared, run]
  );

  const resetQuery = useCallback(
    async (id: QueryId, scope: "personal" | "shared") => {
      if (demo) {
        const rest = without(session, id);
        setSession(rest);
        return;
      }
      if (scope === "personal") {
        const rest = without(personal, id);
        await savePersonalQueries(rest);
        setPersonal(rest);
        run(id, activeQuery(id, { shared: sharedValues }).dql);
        return;
      }
      const existing = shared[id];
      if (existing) await deleteSharedQuery(existing);
      const rest = without(shared, id);
      setShared(rest);
      run(id, activeQuery(id, { personal }).dql);
    },
    [demo, session, personal, shared, sharedValues, run]
  );

  const saveConfig = useCallback(
    async (config: AppConfig) => {
      if (demo) {
        setDemoConfig(config);
        return;
      }
      await storeConfig(config, stored);
      setStored(await loadConfig());
    },
    [demo, stored]
  );

  const value = useMemo<AppStateValue>(
    () => ({
      ready: ready || demo,
      demo,
      setDemo,
      editing,
      setEditing,
      config: demo ? demoConfig : stored.value,
      saveConfig,
      canSaveConfig: demo || canSaveConfig,
      canShareQueries,
      queryFor,
      hasShared: (id) => !demo && shared[id] !== undefined,
      saveQuery,
      resetQuery,
      results: demo ? demoResults : results,
      ensure,
      refresh,
    }),
    [ready, demo, setDemo, editing, demoConfig, stored, saveConfig, canSaveConfig, canShareQueries, queryFor, shared, saveQuery, resetQuery, demoResults, results, ensure, refresh]
  );

  return <Context.Provider value={value}>{children}</Context.Provider>;
};

/** Lets the editor show a widget with the result of a query that isn't saved yet. */
const PreviewContext = createContext<Partial<Record<QueryId, Row[]>>>({});
export const PreviewProvider = PreviewContext.Provider;

export interface QuerySet {
  loading: boolean;
  errors: { id: QueryId; message: string }[];
  notices: string[];
  rows: Partial<Record<QueryId, Row[]>>;
}

/** Runs the given queries once, when the first widget that needs them shows. */
export function useQueries(ids: readonly QueryId[]): QuerySet {
  const { results, ensure } = useAppState();
  const preview = useContext(PreviewContext);
  useEffect(() => ids.forEach(ensure), [ids, ensure]);
  return useMemo(() => {
    const states = ids.map((id) => ({ id, state: results[id] ?? IDLE }));
    return {
      loading: states.some(
        ({ id, state }) => !preview[id] && !state.ranAt && (state.status === "idle" || state.status === "loading")
      ),
      errors: states.flatMap(({ id, state }) =>
        state.status === "error" && !preview[id] ? [{ id, message: state.error ?? "Unknown error" }] : []
      ),
      notices: [...new Set(states.flatMap(({ state }) => state.notices))],
      rows: Object.fromEntries(states.map(({ id, state }) => [id, preview[id] ?? state.rows])),
    };
  }, [ids, results, preview]);
}
