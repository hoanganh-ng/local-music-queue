import type { AskedSong } from "./asked-song.ts";
import { type CloudState, connect, type PlayerHandle } from "./cloud-connection.ts";
import type { Session } from "./session.ts";
import type { startSoundServer } from "./sound-server.ts";
import { STOP_CODES } from "./stop-reasons.ts";
import { findMix, lookUpVideo, runProgram, searchVideos } from "./yt-dlp.ts";
import type { YtDlpRenewal } from "./yt-dlp-renewal.ts";

export function connectCloud(deps: {
  address: string;
  secret: string;
  server: Awaited<ReturnType<typeof startSoundServer>>;
  ytDlp: string;
  renewal: YtDlpRenewal;
  print: (text: string) => void;
  session: Session;
  asked: AskedSong;
  onState: (state: CloudState) => void;
}): PlayerHandle {
  const run = runProgram(deps.ytDlp);
  const player = connect({
    address: deps.address,
    secret: deps.secret,
    sound: deps.server.sound,
    asked: deps.asked,
    lookUp: (videoId) => lookUpVideo(run, videoId),
    search: (text) => deps.renewal.withRenewal(() => searchVideos(run, text)),
    findMix: (seed) => findMix(run, seed),
    renewAfterFailure: () => deps.renewal.afterFailure(),
    now: () => Date.now(),
    later: (ms, runLater) => {
      const timer = setTimeout(runLater, ms);
      return () => clearTimeout(timer);
    },
    random: () => Math.random(),
    print: deps.print,
    exit: (message, reason) => {
      void deps.session.fail(message, STOP_CODES[reason]);
    },
    onState: deps.onState,
  });
  deps.session.attach(player);
  return player;
}

export function renewEveryHour(renewal: YtDlpRenewal): () => void {
  const check = () => {
    void renewal.renewIfOld().catch(() => undefined);
  };
  check();
  const hourly = setInterval(check, 60 * 60 * 1_000);
  hourly.unref();
  return () => clearInterval(hourly);
}
