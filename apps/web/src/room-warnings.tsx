import type { RoomView } from "@lmq/core/usecases/room-view.ts";
import { Icon } from "./icon.tsx";
import type { RoomState } from "./room-connection.ts";
import { dayAndTime } from "./time-of-day.ts";

/** One warning at a time, the one that explains the others first. */
export function RoomWarnings({ status, view }: { status: RoomState["status"]; view: RoomView }) {
  const warning = warningFor(status, view);
  return (
    <div class="strip" role="status">
      {warning !== null && (
        <div class="notice">
          <Icon name="alert" />
          <div>
            <strong>{warning[0]}</strong>
            {warning[1]}
          </div>
        </div>
      )}
    </div>
  );
}

function warningFor(status: RoomState["status"], view: RoomView) {
  const isOwner = view.role === "owner";
  if (status === "connecting") {
    return ["Connection lost", "Reconnecting. The music is not affected."] as const;
  }
  if (!view.isSpeakerOnline) {
    return [
      "The speaker is offline",
      isOwner ? ownerAdvice(view.endsAt) : guestAdvice(view),
    ] as const;
  }
  if (view.pausedBecause === "failures") {
    return [
      "3 songs in a row would not play",
      isOwner
        ? "Check the player on the speaker's computer, then resume. Waiting songs are kept."
        : "Waiting songs are kept, and you can still add more.",
    ] as const;
  }
  return null;
}

function guestAdvice({ current }: RoomView) {
  const back = "You can add songs again once the speaker is back.";
  return current === null ? back : `This song may keep playing. ${back}`;
}

function ownerAdvice(endsAt: RoomView["endsAt"]) {
  const check = "Check that its computer is on and connected.";
  // The room sends a time whenever the speaker is away; the type alone cannot say so.
  if (endsAt === null) return check;
  return `${check} The room falls asleep ${dayAndTime(endsAt, Date.now())} if it stays away.`;
}
