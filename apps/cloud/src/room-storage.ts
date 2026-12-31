import { LOG_ENTRIES_KEPT } from "@lmq/core/domain/limits.ts";
import type { LogEntry, RoomRecord, RoomStore } from "@lmq/core/ports/room-store.ts";
import { isRoomEvent } from "./room-event-shape.ts";
import { isRoomRecord } from "./room-record-shape.ts";
import { isNumber, readSaved, selectIfPresent } from "./saved-data.ts";
import { createStoredChange } from "./stored-change.ts";

type LogRow = { cursor: SqlStorageValue; at: SqlStorageValue; event: SqlStorageValue };

export function createRoomStorage(
  storage: DurableObjectStorage,
): RoomStore & { load(): RoomRecord | null; forgetAlarm(): void } {
  const sql = storage.sql;
  const change = createStoredChange(storage);

  function load(): RoomRecord | null {
    const [row] = selectIfPresent("room", () =>
      sql.exec<{ record: string | null }>("SELECT record FROM room WHERE one = 1").toArray(),
    );
    return row === undefined ? null : readSaved(row.record, isRoomRecord, "room record");
  }

  return {
    load,
    forgetAlarm: change.forgetAlarm,
    change: (_id, apply) =>
      change.run(() => {
        const previous = load();
        const result = apply(previous);
        if (result.save !== null) writeRoom(sql, result.save, previous === null);
        return result;
      }),
    remove: () => {
      change.forgetAlarm();
      return storage.deleteAll();
    },
    readLog: async (_id, before, limit) => {
      const rows = selectIfPresent("log", () =>
        (before === null
          ? sql.exec<LogRow>(
              "SELECT cursor, at, event FROM log ORDER BY cursor DESC LIMIT ?",
              limit,
            )
          : sql.exec<LogRow>(
              "SELECT cursor, at, event FROM log WHERE cursor < ? ORDER BY cursor DESC LIMIT ?",
              before,
              limit,
            )
        ).toArray(),
      );
      return rows.map(({ cursor, at, event }) => {
        if (!isNumber(cursor) || !isNumber(at)) throw new Error("Invalid saved room log position");
        return { cursor, at, event: readSaved(event, isRoomEvent, "room log event") };
      });
    },
  };
}

function writeRoom(
  sql: SqlStorage,
  { record, log }: { readonly record: RoomRecord; readonly log: readonly LogEntry[] },
  isFirstSave: boolean,
): void {
  if (isFirstSave) {
    sql.exec("CREATE TABLE room (one INTEGER PRIMARY KEY CHECK (one = 1), record TEXT)");
    sql.exec("CREATE TABLE log (cursor INTEGER PRIMARY KEY, at INTEGER, event TEXT)");
  }
  sql.exec("INSERT OR REPLACE INTO room (one, record) VALUES (1, ?)", JSON.stringify(record));
  for (const { cursor, at, event } of log) {
    sql.exec(
      "INSERT INTO log (cursor, at, event) VALUES (?, ?, ?)",
      cursor,
      at,
      JSON.stringify(event),
    );
  }
  if (log.length > 0)
    sql.exec("DELETE FROM log WHERE cursor <= ?", record.logCount - LOG_ENTRIES_KEPT);
}
