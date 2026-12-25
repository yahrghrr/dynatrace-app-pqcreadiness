import { describe, expect, it } from "vitest";
import { activeQuery, checkColumns, parseSavedQueries } from "../ui/app/model/overrides";
import { fingerprint, QUERIES } from "../ui/app/model/queries";

const saved = (dql: string, basedOn = fingerprint(QUERIES.probe.dql)) => ({ probe: { dql, basedOn } });

describe("which query runs", () => {
  it("prefers the demo session, then yours, then the shared one, then the built-in", () => {
    const layers = { session: saved("a"), personal: saved("b"), shared: saved("c") };
    expect(activeQuery("probe", layers)).toMatchObject({ dql: "a", origin: "session" });
    expect(activeQuery("probe", { ...layers, session: {} })).toMatchObject({ dql: "b", origin: "personal" });
    expect(activeQuery("probe", { shared: layers.shared })).toMatchObject({ dql: "c", origin: "shared" });
    expect(activeQuery("probe", {})).toEqual({ dql: QUERIES.probe.dql, origin: "built-in", outdated: false });
  });

  it("notices when the built-in query changed after the edit", () => {
    expect(activeQuery("probe", { personal: saved("b") }).outdated).toBe(false);
    expect(activeQuery("probe", { personal: saved("b", "old") }).outdated).toBe(true);
  });
});

describe("stored queries", () => {
  it("ignores anything damaged or unknown", () => {
    for (const bad of [undefined, "", "{", "null", "3", '{"probe":null}', '{"probe":{"dql":" "}}', '{"gone":{"dql":"x"}}']) {
      expect(parseSavedQueries(bad)).toEqual({});
    }
    expect(parseSavedQueries(JSON.stringify(saved("x", "1")))).toEqual(saved("x", "1"));
  });
});

describe("column check", () => {
  it("names the missing columns", () => {
    const row = Object.fromEntries(QUERIES.trend.columns.map((column) => [column, 1]));
    expect(checkColumns("trend", [row]).ok).toBe(true);
    const [gone, ...rest] = QUERIES.trend.columns;
    expect(checkColumns("trend", [Object.fromEntries(rest.map((column) => [column, 1]))])).toMatchObject({ ok: false, missing: [gone] });
    expect(checkColumns("trend", [])).toMatchObject({ ok: true, empty: true });
  });
});
