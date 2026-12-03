import type { Server, Socket } from "socket.io";
import { roomService, type RoomRole } from "../services/room.service.js";

interface JoinRoomPayload {
  code: string;
  role: RoomRole;
  hostToken?: string;
}

interface JoinRoomAcknowledgement {
  success: boolean;
  message?: string;
  code?: string;
  expiresAt?: number;
  peerConnected?: boolean;
}

interface WebRTCSignalPayload {
  code: string;
  data: unknown;
}

export function registerRoomSignaling(io: Server): void {
  io.on("connection", (socket: Socket) => {
    console.log(`Client connected: ${socket.id}`);

    const relayWebRTCSignal = (
        eventName: string,
        payload: WebRTCSignalPayload
    ) => {
        if (
            !payload ||
            typeof payload.code !== "string" ||
            typeof payload.data === "undefined"
        ) {
            return;
        }

        const room = roomService.getRoom(payload.code);

        if (!room) {
            socket.emit("webrtc-error", {
                message: "Transfer room not found or expired.",
            });
            return;
        }

        const isSender = room.senderSocketId === socket.id;
        const isReceiver = room.receiverSocketId === socket.id;

        if (!isSender && !isReceiver) {
            socket.emit("webrtc-error", {
                message: "You are not authorized to send signaling data for this room.",
            });
            return;
        }

        const peerSocketId = isSender
            ? room.receiverSocketId
            : room.senderSocketId;

        if (!peerSocketId) {
            socket.emit("webrtc-error", {
                message: "The other participant is not connected yet.",
            });
            return;
        }

        io.to(peerSocketId).emit(eventName, {
            code: payload.code,
            data: payload.data,
        });
    };

    socket.on(
      "join-room",
      async (
        payload: JoinRoomPayload,
        acknowledge?: (response: JoinRoomAcknowledgement) => void
      ) => {
        const reply = (
          response: JoinRoomAcknowledgement
        ) => {
          if (typeof acknowledge === "function") {
            acknowledge(response);
          }
        };

        if (
          !payload ||
          typeof payload !== "object" ||
          typeof payload.code !== "string" ||
          !/^[A-HJ-NP-Z2-9]{8}$/.test(payload.code) ||
          !["sender", "receiver"].includes(payload.role)
        ) {
          reply({
            success: false,
            message: "Invalid room details",
          });
          return;
        }

        const result = roomService.joinRoom(
          payload.code,
          socket.id,
          payload.role,
          payload.hostToken
        );

        if (!result.success || !result.room) {
          reply({
            success: false,
            message: result.error,
          });
          return;
        }

        // Check whether the other participant was already connected.
        const peerConnected =
        payload.role === "sender"
            ? Boolean(result.room.receiverSocketId)
            : Boolean(result.room.senderSocketId);

        await socket.join(payload.code);

        reply({
            success: true,
            message: "Successfully joined transfer room",
            code: result.room.code,
            expiresAt: result.room.expiresAt,
            peerConnected,
        });

        // Notify the participant who was already in the room.
        socket.to(payload.code).emit("peer-joined", {
            role: payload.role,
        });

        console.log(
          `Device joined room ${payload.code} as ${payload.role}`
        );
      }
    );

    socket.on("webrtc-offer", (payload: WebRTCSignalPayload) => {
        relayWebRTCSignal("webrtc-offer", payload);
    });

    socket.on("webrtc-answer", (payload: WebRTCSignalPayload) => {
        relayWebRTCSignal("webrtc-answer", payload);
    });

    socket.on(
        "webrtc-ice-candidate",
        (payload: WebRTCSignalPayload) => {
            relayWebRTCSignal("webrtc-ice-candidate", payload);
        }
    );

    socket.on("disconnect", (reason) => {
      const participant = roomService.removeParticipant(socket.id);

      if (participant) {
        if (participant.role === "sender") {
          io.to(participant.code).emit("room-closed", {
            message: "The sender disconnected",
          });
        } else {
          io.to(participant.code).emit("peer-left", {
            message: "The receiver disconnected",
          });
        }

        console.log(
          `Participant disconnected from room ${participant.code}`
        );
      }

      console.log(`Client disconnected: ${socket.id} | ${reason}`);
    });
  });
}
