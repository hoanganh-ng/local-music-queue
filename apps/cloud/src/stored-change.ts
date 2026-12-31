type Change<R> = { readonly wakeAt: number | null; readonly reply: R };

export function createStoredChange(storage: DurableObjectStorage) {
  let lastAlarm: number | null | undefined;
  return {
    async run<R>(apply: () => Change<R>): Promise<R> {
      const change = storage.transactionSync(() => {
        const change = apply();
        if (change.wakeAt !== lastAlarm) {
          // The alarm mutation joins the SQLite transaction before the promise is returned.
          if (change.wakeAt === null) void storage.deleteAlarm();
          else void storage.setAlarm(change.wakeAt);
        }
        return change;
      });
      lastAlarm = change.wakeAt;
      return change.reply;
    },
    /** Call when the alarm fired or was changed elsewhere, so that the next change sets it again. */
    forgetAlarm(): void {
      lastAlarm = undefined;
    },
  };
}
