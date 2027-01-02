import { expect, test } from "vitest";
import { listOutputs } from "../src/sound-outputs.ts";
import type { RunProgram } from "../src/yt-dlp.ts";

const dump = JSON.stringify([
  { id: 1, type: "PipeWire:Interface:Metadata" },
  {
    id: 30,
    type: "PipeWire:Interface:Node",
    info: {
      props: {
        "media.class": "Audio/Source",
        "node.name": "alsa_input.mic",
        "node.description": "Microphone",
      },
    },
  },
  {
    id: 42,
    type: "PipeWire:Interface:Node",
    info: {
      props: {
        "media.class": "Audio/Sink",
        "node.name": "alsa_output.pci",
        "node.description": "Built-in Audio",
      },
    },
  },
  {
    id: 43,
    info: { props: { "media.class": "Audio/Sink", "node.name": "incomplete" } },
  },
  "not a node",
]);

test("outputs are read from pw-dump", async () => {
  let seen: readonly string[] | undefined;
  const run: RunProgram = async (args) => {
    seen = args;
    return { code: 0, stdout: dump };
  };
  expect(await listOutputs(run)).toEqual([
    { name: "alsa_output.pci", description: "Built-in Audio" },
  ]);
  expect(seen).toEqual([]);
});

test("a missing pw-dump gives null", async () => {
  expect(await listOutputs(async () => ({ code: 1, stdout: "" }))).toBeNull();
  expect(
    await listOutputs(async () => {
      throw new Error("missing");
    }),
  ).toBeNull();
});

test("broken pw-dump output gives null", async () => {
  expect(await listOutputs(async () => ({ code: 0, stdout: "{" }))).toBeNull();
});

function sink(name: string, description: string, type = "PipeWire:Interface:Node") {
  return {
    type,
    info: {
      props: {
        "media.class": "Audio/Sink",
        "node.name": name,
        "node.description": description,
      },
    },
  };
}

test("a name that cannot be used is left out", async () => {
  const longest = "b".repeat(1_000);
  const stdout = JSON.stringify([
    sink("", "Empty"),
    sink("has\0nul", "Nul"),
    sink("a".repeat(1_001), "Too long"),
    sink(longest, "Longest"),
    sink("alsa_output.gone", "Unplugged"),
  ]);
  expect(await listOutputs(async () => ({ code: 0, stdout }))).toEqual([
    { name: longest, description: "Longest" },
    { name: "alsa_output.gone", description: "Unplugged" },
  ]);
});

test("a sink that is not a node is left out", async () => {
  const stdout = JSON.stringify([
    sink("not-a-node", "Device", "PipeWire:Interface:Device"),
    sink("alsa_output.pci", "Built-in Audio"),
  ]);
  expect(await listOutputs(async () => ({ code: 0, stdout }))).toEqual([
    { name: "alsa_output.pci", description: "Built-in Audio" },
  ]);
});
