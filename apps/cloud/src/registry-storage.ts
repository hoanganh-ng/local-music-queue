import { Registry } from "@lmq/core/domain/registry.ts";
import type { RegistryRecord, RegistryStore } from "@lmq/core/ports/registry-store.ts";
import { isRegistryRecord } from "./registry-record-shape.ts";
import { readSaved, selectIfPresent } from "./saved-data.ts";
import { createStoredChange } from "./stored-change.ts";

export function createRegistryStorage(
  storage: DurableObjectStorage,
): RegistryStore & { load(): RegistryRecord; forgetAlarm(): void } {
  const sql = storage.sql;
  const change = createStoredChange(storage);

  function loadSaved(): RegistryRecord | null {
    const [row] = selectIfPresent("registry", () =>
      sql.exec<{ record: string | null }>("SELECT record FROM registry WHERE one = 1").toArray(),
    );
    return row === undefined ? null : readSaved(row.record, isRegistryRecord, "registry record");
  }

  return {
    load: () => loadSaved() ?? emptyRegistry(),
    forgetAlarm: change.forgetAlarm,
    change: (apply) =>
      change.run(() => {
        const loaded = loadSaved();
        const result = apply(loaded ?? emptyRegistry());
        if (result.save !== null) {
          if (loaded === null) {
            sql.exec(
              "CREATE TABLE registry (one INTEGER PRIMARY KEY CHECK (one = 1), record TEXT)",
            );
          }
          sql.exec(
            "INSERT OR REPLACE INTO registry (one, record) VALUES (1, ?)",
            JSON.stringify(result.save),
          );
        }
        return result;
      }),
  };
}

function emptyRegistry(): RegistryRecord {
  return { registry: Registry.empty().toSnapshot(), pairingIds: [], starting: [] };
}
