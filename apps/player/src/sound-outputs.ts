import * as v from "valibot";
import type { RunProgram } from "./yt-dlp.ts";

const NAME_LIMIT = 1_000;

/** Empty, a NUL, or a name too long for the environment cannot be given to the browser. */
export function canUseOutput(name: string): boolean {
  return name !== "" && !name.includes("\0") && name.length <= NAME_LIMIT;
}

const sink = v.object({
  type: v.literal("PipeWire:Interface:Node"),
  info: v.object({
    props: v.object({
      "media.class": v.literal("Audio/Sink"),
      "node.name": v.pipe(v.string(), v.check(canUseOutput)),
      "node.description": v.string(),
    }),
  }),
});

export async function listOutputs(
  run: RunProgram,
): Promise<readonly { name: string; description: string }[] | null> {
  let result: { code: number; stdout: string };
  try {
    result = await run([]);
  } catch {
    return null;
  }
  if (result.code !== 0) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(result.stdout);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed)) return null;
  const outputs: { name: string; description: string }[] = [];
  for (const item of parsed) {
    // pw-dump prints whatever the sound system has; one odd node must not hide the rest.
    const node = v.safeParse(sink, item);
    if (!node.success) continue;
    outputs.push({
      name: node.output.info.props["node.name"],
      description: node.output.info.props["node.description"],
    });
  }
  return outputs;
}
