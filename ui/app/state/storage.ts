import { appSettingsObjectsClient } from "@dynatrace-sdk/client-app-settings-v2";
import { stateClient } from "@dynatrace-sdk/client-state";
import { configProblem, DEFAULT_CONFIG } from "../model/config";
import { parseSavedQueries, type SavedQueries, type SavedQuery } from "../model/overrides";
import type { AppConfig, Criticality, QueryId } from "../model/types";
import { QUERIES } from "../model/queries";

const PERSONAL_KEY = "personal-queries";
export const QUERY_SCHEMA = "pqc-shared-queries";
export const CONFIG_SCHEMA = "pqc-scoring";

interface Stored<T> {
  objectId?: string;
  version?: string;
  value: T;
}

export type SharedQueries = Partial<Record<QueryId, Stored<SavedQuery>>>;

function isNotFound(error: unknown): boolean {
  const status = (error as { response?: { status?: number } } | undefined)?.response?.status;
  return status === 404;
}

export async function loadPersonalQueries(): Promise<SavedQueries> {
  try {
    const state = await stateClient.getUserAppState({ key: PERSONAL_KEY });
    return parseSavedQueries(state.value);
  } catch (error) {
    if (isNotFound(error)) return {};
    throw error;
  }
}

export async function savePersonalQueries(queries: SavedQueries): Promise<void> {
  await stateClient.setUserAppState({
    key: PERSONAL_KEY,
    body: { value: JSON.stringify(queries) },
  });
}

async function listObjects(schemaId: string) {
  const list = await appSettingsObjectsClient.getAppSettingsObjects({
    filter: `schemaId = '${schemaId}'`,
    addFields: "value",
    pageSize: 500,
  });
  return list.items;
}

export async function loadSharedQueries(): Promise<SharedQueries> {
  const result: SharedQueries = {};
  for (const item of await listObjects(QUERY_SCHEMA)) {
    const value = item.value as { queryId?: string; dql?: string; basedOn?: string } | undefined;
    if (value?.queryId && value.queryId in QUERIES && value.dql) {
      result[value.queryId as QueryId] = {
        objectId: item.objectId,
        version: item.version,
        value: { dql: value.dql, basedOn: value.basedOn ?? "" },
      };
    }
  }
  return result;
}

async function store(schemaId: string, value: Record<string, unknown>, existing?: Stored<unknown>) {
  if (existing?.objectId && existing.version) {
    await appSettingsObjectsClient.putAppSettingsObjectByObjectId({
      objectId: existing.objectId,
      optimisticLockingVersion: existing.version,
      body: { value },
    });
  } else {
    await appSettingsObjectsClient.postAppSettingsObject({ body: { schemaId, value } });
  }
}

export async function saveSharedQuery(
  id: QueryId,
  query: SavedQuery,
  existing?: Stored<SavedQuery>
): Promise<void> {
  await store(QUERY_SCHEMA, { queryId: id, ...query }, existing);
}

export async function deleteSharedQuery(existing: Stored<SavedQuery>): Promise<void> {
  if (!existing.objectId || !existing.version) return;
  await appSettingsObjectsClient.deleteAppSettingsObjectByObjectId({
    objectId: existing.objectId,
    optimisticLockingVersion: existing.version,
  });
}

/** Settings objects are flat, because that is what the settings screen shows best. */
interface FlatConfig {
  weightKeyExchange: number;
  weightProtocol: number;
  weightLibrary: number;
  weightCertificate: number;
  bandInProgress: number;
  bandLargelyReady: number;
  bandReady: number;
  minCoverage: number;
  readyCoverage: number;
  endpoints: { endpoint: string; criticality: number }[];
  libraries: { name: string; minVersion: string }[];
}

export function toFlat(config: AppConfig): FlatConfig {
  return {
    weightKeyExchange: config.weights.keyExchange,
    weightProtocol: config.weights.protocol,
    weightLibrary: config.weights.library,
    weightCertificate: config.weights.certificate,
    bandInProgress: config.bands.inProgress,
    bandLargelyReady: config.bands.largelyReady,
    bandReady: config.bands.ready,
    minCoverage: config.minCoverage,
    readyCoverage: config.readyCoverage,
    endpoints: config.endpoints,
    libraries: config.libraries,
  };
}

export function fromFlat(flat: Partial<FlatConfig>): AppConfig {
  const d = DEFAULT_CONFIG;
  const config: AppConfig = {
    weights: {
      keyExchange: flat.weightKeyExchange ?? d.weights.keyExchange,
      protocol: flat.weightProtocol ?? d.weights.protocol,
      library: flat.weightLibrary ?? d.weights.library,
      certificate: flat.weightCertificate ?? d.weights.certificate,
    },
    bands: {
      inProgress: flat.bandInProgress ?? d.bands.inProgress,
      largelyReady: flat.bandLargelyReady ?? d.bands.largelyReady,
      ready: flat.bandReady ?? d.bands.ready,
    },
    minCoverage: flat.minCoverage ?? d.minCoverage,
    readyCoverage: flat.readyCoverage ?? d.readyCoverage,
    endpoints: (flat.endpoints ?? []).map((e) => ({
      endpoint: e.endpoint.toLowerCase(),
      criticality: Math.min(3, Math.max(1, Math.round(e.criticality))) as Criticality,
    })),
    libraries: flat.libraries ?? d.libraries,
  };
  return config;
}

export async function loadConfig(): Promise<Stored<AppConfig>> {
  const [item] = await listObjects(CONFIG_SCHEMA);
  if (!item?.value) return { value: DEFAULT_CONFIG };
  const config = fromFlat(item.value);
  const problem = configProblem(config);
  if (problem) throw new Error(`The saved settings are not usable. ${problem}`);
  return { objectId: item.objectId, version: item.version, value: config };
}

export async function saveConfig(config: AppConfig, existing: Stored<AppConfig>): Promise<void> {
  await store(CONFIG_SCHEMA, { ...toFlat(config) }, existing);
}

export async function canWriteShared(schemaId: string): Promise<boolean> {
  const [permission] = await appSettingsObjectsClient.resolveEffectivePermissions({
    body: {
      permissions: [{ permission: "app-settings:objects:write", context: { schemaId } }],
    },
  });
  // "condition" means it depends on the object, so let the server decide.
  return permission !== undefined && permission.granted !== "false";
}
