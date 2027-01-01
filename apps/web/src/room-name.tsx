import type { RoomView } from "@lmq/core/usecases/room-view.ts";

/** At the top of the song's side, whether or not a song plays. */
export function RoomName({ view }: { view: RoomView }) {
  return (
    <p class="room-name">
      <small>Room</small> <strong>{view.code}</strong>
    </p>
  );
}
