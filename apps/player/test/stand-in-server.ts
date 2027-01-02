import { createHash } from "node:crypto";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { Socket } from "node:net";

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

export type StandInSocket = {
  readonly headers: IncomingMessage["headers"];
  readonly received: string[];
  readonly closed: boolean;
  send(text: string): void;
  close(code: number, reason?: string): void;
  drop(): void;
};

export type StandIn = {
  readonly address: string;
  readonly sockets: StandInSocket[];
  refuse: number | null;
  outdated: boolean;
  replaceOlder: boolean;
  isSilent: boolean;
  close(): Promise<void>;
};

export async function startStandIn(): Promise<StandIn> {
  const sockets: StandInSocket[] = [];
  const state = {
    refuse: null as number | null,
    outdated: false,
    replaceOlder: true,
    isSilent: false,
  };
  const server = createServer();
  server.on("upgrade", (request, socket) => {
    upgrade(request, socket as Socket, sockets, state);
  });
  await listen(server);
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("No port");
  return {
    address: `http://127.0.0.1:${address.port}`,
    sockets,
    get refuse() {
      return state.refuse;
    },
    set refuse(value) {
      state.refuse = value;
    },
    get outdated() {
      return state.outdated;
    },
    set outdated(value) {
      state.outdated = value;
    },
    get replaceOlder() {
      return state.replaceOlder;
    },
    set replaceOlder(value) {
      state.replaceOlder = value;
    },
    get isSilent() {
      return state.isSilent;
    },
    set isSilent(value) {
      state.isSilent = value;
    },
    close: () => closeServer(server, sockets),
  };
}

function listen(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
}

function closeServer(server: Server, sockets: StandInSocket[]): Promise<void> {
  for (const socket of sockets) socket.drop();
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

function upgrade(
  request: IncomingMessage,
  socket: Socket,
  sockets: StandInSocket[],
  state: { refuse: number | null; outdated: boolean; replaceOlder: boolean; isSilent: boolean },
): void {
  if (state.refuse !== null) {
    socket.end(`HTTP/1.1 ${state.refuse} Refused\r\nConnection: close\r\n\r\n`);
    return;
  }
  const key = request.headers["sec-websocket-key"];
  if (typeof key !== "string") {
    socket.destroy();
    return;
  }
  const accept = createHash("sha1").update(`${key}${GUID}`).digest("base64");
  socket.write(
    "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n" +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
  );
  const held = wrap(socket, request.headers, state);
  sockets.push(held);
  if (state.outdated) {
    held.close(4005, "outdated");
    return;
  }
  if (state.replaceOlder) {
    const secret = request.headers.authorization;
    for (const older of sockets) {
      if (older !== held && older.headers.authorization === secret) older.close(4009, "replaced");
    }
  }
}

function wrap(
  socket: Socket,
  headers: IncomingMessage["headers"],
  state: { isSilent: boolean },
): StandInSocket {
  const received: string[] = [];
  let closed = false;
  let buffer: Buffer = Buffer.alloc(0);
  socket.on("error", () => undefined);
  socket.on("data", (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    buffer = readFrames(buffer, (opcode, payload) => {
      if (opcode === 1) {
        const text = payload.toString("utf8");
        received.push(text);
        if (text === "ping" && !state.isSilent) writeFrame(socket, 1, Buffer.from("pong"));
      } else if (opcode === 8) {
        closed = true;
        writeFrame(socket, 8, payload.subarray(0, 2));
        socket.end();
      }
    });
  });
  return {
    headers,
    received,
    get closed() {
      return closed;
    },
    send: (text) => writeFrame(socket, 1, Buffer.from(text)),
    close: (code, reason = "") => {
      const payload = Buffer.alloc(2 + Buffer.byteLength(reason));
      payload.writeUInt16BE(code, 0);
      payload.write(reason, 2);
      writeFrame(socket, 8, payload);
      socket.end();
    },
    drop: () => socket.destroy(),
  };
}

function readFrames(buffer: Buffer, onFrame: (opcode: number, payload: Buffer) => void): Buffer {
  let offset = 0;
  while (offset + 2 <= buffer.length) {
    const first = buffer[offset] ?? 0;
    const second = buffer[offset + 1] ?? 0;
    const opcode = first & 0x0f;
    const masked = (second & 0x80) !== 0;
    let length = second & 0x7f;
    let header = 2;
    if (length === 126) {
      if (offset + 4 > buffer.length) break;
      length = buffer.readUInt16BE(offset + 2);
      header = 4;
    } else if (length === 127) {
      if (offset + 10 > buffer.length) break;
      length = Number(buffer.readBigUInt64BE(offset + 2));
      header = 10;
    }
    const maskAt = offset + header;
    const dataAt = maskAt + (masked ? 4 : 0);
    if (dataAt + length > buffer.length) break;
    const payload = Buffer.from(buffer.subarray(dataAt, dataAt + length));
    if (masked) {
      const mask = buffer.subarray(maskAt, maskAt + 4);
      for (let i = 0; i < payload.length; i++) payload[i] = (payload[i] ?? 0) ^ (mask[i % 4] ?? 0);
    }
    onFrame(opcode, payload);
    offset = dataAt + length;
  }
  return buffer.subarray(offset);
}

function writeFrame(socket: Socket, opcode: number, payload: Buffer): void {
  if (socket.destroyed || !socket.writable) return;
  const header =
    payload.length < 126
      ? Buffer.from([0x80 | opcode, payload.length])
      : payload.length < 65536
        ? Buffer.from([0x80 | opcode, 126, payload.length >> 8, payload.length & 0xff])
        : null;
  if (header === null) throw new Error("Frame too large");
  socket.write(Buffer.concat([header, payload]));
}

export async function until(check: () => boolean, ms = 2_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < ms) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("Timed out");
}
