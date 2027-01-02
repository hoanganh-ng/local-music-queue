import { startPlayer } from "./main.ts";

try {
  const player = await startPlayer({
    name: "local-music-queue-dev",
    address: process.env.MUSIC_QUEUE_ADDRESS || "http://localhost:8787",
  });
  const halt = () => {
    void player.stop().then(() => process.exit(0));
  };
  process.on("SIGINT", halt);
  process.on("SIGTERM", halt);
} catch (error) {
  console.error(error instanceof Error ? error.message : "The player could not start.");
  process.exit(1);
}
