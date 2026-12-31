import { Registry } from "@lmq/core/domain/registry.ts";
import type { RegistryRecord, RegistryStore } from "@lmq/core/ports/registry-store.ts";
import { isRegistryRecord } from "./registry-record-shape.ts";
import { readSaved, selectIfPresent } from "./saved-data.ts";
import { createStoredChange } from "./stored-change.ts";

export function createRegistryStorage(
  storage: DurableObjectStorage,
): RegistryStore & { forgetAlarm(): void } {
  const sql = storage.sql;
  const change = createStoredChange(storage);
  return {
    forgetAlarm: change.forgetAlarm,
    change: (apply) =>
      change.run(() => {
        const [row] = selectIfPresent("registry", () =>
          sql
            .exec<{ record: string | null }>("SELECT record FROM registry WHERE one = 1")
            .toArray(),
        );
        const loaded =
          row === undefined
            ? emptyRegistry()
            : readSaved(row.record, isRegistryRecord, "registry record");
        const result = apply(loaded);
        if (result.save !== null) {
          if (row === undefined) {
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
