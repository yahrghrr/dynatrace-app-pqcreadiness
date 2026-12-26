import { expect, it, vi } from "vitest";
import { DEFAULT_CONFIG } from "../ui/app/model/config";
import { CONFIG_SCHEMA, loadConfig, loadSharedQueries, QUERY_SCHEMA } from "../ui/app/state/storage";

const list = vi.hoisted(() => vi.fn(() => Promise.resolve({ items: [], totalCount: 0 })));
vi.mock("@dynatrace-sdk/client-app-settings-v2", () => ({ appSettingsObjectsClient: { getAppSettingsObjects: list } }));
vi.mock("@dynatrace-sdk/client-state", () => ({ stateClient: {} }));

// Dynatrace answers 400 without schemaId, although the client's types say it is optional.
it("names the schema when it loads shared settings", async () => {
  expect((await loadConfig()).value).toEqual(DEFAULT_CONFIG);
  expect(await loadSharedQueries()).toEqual({});
  expect(list).toHaveBeenNthCalledWith(1, expect.objectContaining({ schemaId: CONFIG_SCHEMA }));
  expect(list).toHaveBeenNthCalledWith(2, expect.objectContaining({ schemaId: QUERY_SCHEMA }));
});
