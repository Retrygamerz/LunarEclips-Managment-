import { Socket } from "node:net";

type VarInt = { value: number; bytesRead: number };
type StatusPayload = {
  version?: { name?: unknown };
  players?: { online?: unknown; max?: unknown };
};

export type MinecraftStatus = {
  version: string;
  players: { online: number; max: number };
  roundTripLatency: number;
};

function encodeVarInt(value: number) {
  const bytes: number[] = [];
  let remaining = value;
  do {
    let byte = remaining & 0x7f;
    remaining >>>= 7;
    if (remaining > 0) byte |= 0x80;
    bytes.push(byte);
  } while (remaining > 0);
  return Buffer.from(bytes);
}

function readVarInt(buffer: Buffer, offset = 0): VarInt | null {
  let value = 0;
  for (let index = 0; index < 5; index += 1) {
    if (offset + index >= buffer.length) return null;
    const byte = buffer[offset + index]!;
    value += (byte & 0x7f) * 2 ** (7 * index);
    if ((byte & 0x80) === 0) return { value, bytesRead: index + 1 };
  }
  throw new Error("Minecraft server sent an invalid VarInt.");
}

function framePacket(payload: Buffer) {
  return Buffer.concat([encodeVarInt(payload.length), payload]);
}

function decodeFrame(buffer: Buffer) {
  const length = readVarInt(buffer);
  if (!length) return null;
  if (length.value > 1_000_000) throw new Error("Minecraft server packet exceeds the size limit.");
  const end = length.bytesRead + length.value;
  if (buffer.length < end) return null;
  return { packet: buffer.subarray(length.bytesRead, end), remaining: buffer.subarray(end) };
}

class PacketReader {
  private buffer: Buffer<ArrayBufferLike> = Buffer.alloc(0);
  private readonly packets: Buffer[] = [];
  private readonly waiters: Array<{ resolve: (packet: Buffer) => void; reject: (error: Error) => void; timer: NodeJS.Timeout }> = [];
  private failure: Error | null = null;

  constructor(socket: Socket) {
    socket.on("data", (chunk: Buffer) => {
      try {
        this.buffer = Buffer.concat([this.buffer, chunk]);
        let frame = decodeFrame(this.buffer);
        while (frame) {
          this.buffer = frame.remaining;
          const waiter = this.waiters.shift();
          if (waiter) {
            clearTimeout(waiter.timer);
            waiter.resolve(frame.packet);
          } else {
            this.packets.push(frame.packet);
          }
          frame = decodeFrame(this.buffer);
        }
      } catch (error) {
        this.fail(error instanceof Error ? error : new Error("Invalid Minecraft server response."));
      }
    });
    socket.on("error", (error) => this.fail(error));
  }

  read(timeoutMs: number) {
    const packet = this.packets.shift();
    if (packet) return Promise.resolve(packet);
    if (this.failure) return Promise.reject(this.failure);
    return new Promise<Buffer>((resolve, reject) => {
      const waiter = {
        resolve,
        reject,
        timer: setTimeout(() => {
          const index = this.waiters.indexOf(waiter);
          if (index >= 0) this.waiters.splice(index, 1);
          reject(new Error("Minecraft server response timed out."));
        }, timeoutMs)
      };
      this.waiters.push(waiter);
    });
  }

  private fail(error: Error) {
    this.failure = error;
    for (const waiter of this.waiters.splice(0)) {
      clearTimeout(waiter.timer);
      waiter.reject(error);
    }
  }
}

function parseStatusPacket(packet: Buffer): StatusPayload {
  const packetId = readVarInt(packet);
  if (!packetId || packetId.value !== 0) throw new Error("Minecraft server returned an invalid status packet.");
  const stringLength = readVarInt(packet, packetId.bytesRead);
  if (!stringLength) throw new Error("Minecraft server returned an incomplete status packet.");
  const start = packetId.bytesRead + stringLength.bytesRead;
  const end = start + stringLength.value;
  if (end > packet.length) throw new Error("Minecraft server returned a truncated status document.");
  return JSON.parse(packet.subarray(start, end).toString("utf8")) as StatusPayload;
}

function parsePingPacket(packet: Buffer) {
  const packetId = readVarInt(packet);
  if (!packetId || packetId.value !== 1 || packet.length < packetId.bytesRead + 8) {
    throw new Error("Minecraft server returned an invalid ping response.");
  }
}

export async function pingMinecraftServer(host: string, port: number, timeoutMs = 5000): Promise<MinecraftStatus> {
  const socket = new Socket();
  const reader = new PacketReader(socket);
  socket.setNoDelay(true);
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Minecraft server connection timed out.")), timeoutMs);
      socket.once("connect", () => { clearTimeout(timer); resolve(); });
      socket.once("error", (error) => { clearTimeout(timer); reject(error); });
      socket.connect({ host, port });
    });

    const hostBytes = Buffer.from(host, "utf8");
    if (hostBytes.length > 255) throw new Error("Minecraft server host is too long.");
    const handshake = Buffer.concat([
      encodeVarInt(0),
      encodeVarInt(765),
      encodeVarInt(hostBytes.length),
      hostBytes,
      Buffer.from([(port >>> 8) & 0xff, port & 0xff]),
      encodeVarInt(1)
    ]);
    const statusResponse = reader.read(timeoutMs);
    socket.write(Buffer.concat([framePacket(handshake), framePacket(encodeVarInt(0))]));
    const payload = parseStatusPacket(await statusResponse);
    const online = payload.players?.online;
    const max = payload.players?.max;
    if (typeof online !== "number" || typeof max !== "number") {
      throw new Error("Minecraft server returned incomplete player information.");
    }

    const pingStartedAt = Date.now();
    const pingData = Buffer.alloc(8);
    pingData.writeBigInt64BE(BigInt(pingStartedAt));
    const pingResponse = reader.read(timeoutMs);
    socket.write(framePacket(Buffer.concat([encodeVarInt(1), pingData])));
    parsePingPacket(await pingResponse);
    return {
      version: typeof payload.version?.name === "string" ? payload.version.name : "Unknown",
      players: { online, max },
      roundTripLatency: Date.now() - pingStartedAt
    };
  } finally {
    socket.destroy();
  }
}
