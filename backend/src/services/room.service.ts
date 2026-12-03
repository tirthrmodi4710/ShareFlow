import { randomBytes, randomInt } from "node:crypto";

export type RoomRole = "sender" | "receiver";

export interface TransferRoom {
  code: string;
  hostToken: string;
  senderSocketId: string | null;
  receiverSocketId: string | null;
  createdAt: number;
  expiresAt: number;
}

const ROOM_TTL = 10 * 60 * 1000;
const ROOM_CODE_LENGTH = 8;
const MAX_ROOMS = 1000;

// Avoid ambiguous characters such as 0, O, 1 and I.
const CODE_CHARACTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

class RoomService {
  private rooms = new Map<string, TransferRoom>();

  private generateRoomCode(): string {
    let code = "";

    for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
      code += CODE_CHARACTERS[
        randomInt(0, CODE_CHARACTERS.length)
      ];
    }

    return code;
  }

  private generateHostToken(): string {
    return randomBytes(32).toString("hex");
  }

  createRoom() {
    this.cleanupExpiredRooms();

    if (this.rooms.size >= MAX_ROOMS) {
      throw new Error("SERVER_CAPACITY_REACHED");
    }

    let code: string;

    do {
      code = this.generateRoomCode();
    } while (this.rooms.has(code));

    const now = Date.now();

    const room: TransferRoom = {
      code,
      hostToken: this.generateHostToken(),
      senderSocketId: null,
      receiverSocketId: null,
      createdAt: now,
      expiresAt: now + ROOM_TTL,
    };

    this.rooms.set(code, room);

    return {
      code: room.code,
      hostToken: room.hostToken,
      expiresAt: room.expiresAt,
    };
  }

  getRoom(code: string): TransferRoom | undefined {
    const room = this.rooms.get(code);

    if (!room) return undefined;

    if (room.expiresAt <= Date.now()) {
      this.rooms.delete(code);
      return undefined;
    }

    return room;
  }

  joinRoom(
    code: string,
    socketId: string,
    role: RoomRole,
    hostToken?: string
  ): { success: boolean; error?: string; room?: TransferRoom } {
    const room = this.getRoom(code);

    if (!room) {
      return { success: false, error: "ROOM_NOT_FOUND" };
    }

    if (role === "sender") {
      if (!hostToken || hostToken !== room.hostToken) {
        return { success: false, error: "INVALID_HOST_TOKEN" };
      }

      if (
        room.senderSocketId &&
        room.senderSocketId !== socketId
      ) {
        return { success: false, error: "SENDER_ALREADY_CONNECTED" };
      }

      room.senderSocketId = socketId;

      return { success: true, room };
    }

    if (role === "receiver") {
      if (room.receiverSocketId) {
        return { success: false, error: "ROOM_ALREADY_FULL" };
      }

      room.receiverSocketId = socketId;

      return { success: true, room };
    }

    return { success: false, error: "INVALID_ROLE" };
  }

  removeParticipant(socketId: string): {
    code: string;
    role: RoomRole;
  } | null {
    for (const [code, room] of this.rooms.entries()) {
      if (room.senderSocketId === socketId) {
        this.rooms.delete(code);
        return { code, role: "sender" };
      }

      if (room.receiverSocketId === socketId) {
        room.receiverSocketId = null;
        return { code, role: "receiver" };
      }
    }

    return null;
  }
  
  cleanupExpiredRooms(): string[] {
    const now = Date.now();
    const expiredCodes: string[] = [];

    for (const [code, room] of this.rooms.entries()) {
        if (room.expiresAt <= now) {
        this.rooms.delete(code);
        expiredCodes.push(code);
        }
    }

    return expiredCodes;
    }

}

export const roomService = new RoomService();