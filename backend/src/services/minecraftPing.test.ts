import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, type AddressInfo } from "node:net";
import test from "node:test";
import { pingMinecraftServer } from "./minecraftPing.js";

function encodeVarInt(value: number) {
  const bytes: number[] = [];
  do {
    let byte = value & 0x7f;
    value >>>= 7;
    if (value) byte |= 0x80;
    bytes.push(byte);
  } while (value);
  return Buffer.from(bytes);
}

function frame(payload: Buffer) {
  return Buffer.concat([encodeVarInt(payload.length), payload]);
}

function readVarInt(buffer: Buffer) {
  let value = 0;
  for (let index = 0; index < 5; index += 1) {
    const byte = buffer[index]!;
    value |= (byte & 0x7f) << (7 * index);
    if ((byte & 0x80) === 0) return { value, bytesRead: index + 1 };
  }
  throw new Error("Invalid test packet.");
}

test("performs a Minecraft status request and ping handshake", async () => {
  const server = createServer((socket) => {
    let buffer = Buffer.alloc(0);
    socket.on("data", (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      while (buffer.length) {
        const length = readVarInt(buffer);
        if (buffer.length < length.bytesRead + length.value) return;
        const packet = buffer.subarray(length.bytesRead, length.bytesRead + length.value);
        buffer = buffer.subarray(length.bytesRead + length.value);
        const packetId = readVarInt(packet);
        if (packetId.value === 0 && packet.length === packetId.bytesRead) {
          const response = Buffer.from(JSON.stringify({
            version: { name: "Test 1.21" },
            players: { online: 3, max: 20 }
          }));
          socket.write(frame(Buffer.concat([encodeVarInt(0), encodeVarInt(response.length), response])));
        } else if (packetId.value === 1) {
          socket.write(frame(packet));
        }
      }
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address() as AddressInfo;
  try {
    const status = await pingMinecraftServer("127.0.0.1", address.port);
    assert.deepEqual(status.players, { online: 3, max: 20 });
    assert.equal(status.version, "Test 1.21");
    assert.ok(status.roundTripLatency >= 0);
  } finally {
    const closed = once(server, "close");
    server.close();
    await closed;
  }
});
