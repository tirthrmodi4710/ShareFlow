
import type { Socket } from "socket.io-client";

import {
  createPeerConnection,
  createOffer,
  createAnswer,
  applyAnswer,
  addIceCandidate,
  closePeerConnection,
} from "./peerConnection";

type RoomRole = "sender" | "receiver";

interface SignalPayload {
  code: string;
  data: RTCSessionDescriptionInit | RTCIceCandidateInit;
}

interface WebRTCManagerConfig {
  socket: Socket;
  roomCode: string;
  role: RoomRole;

  onConnectionStateChange: (
    state: RTCPeerConnectionState
  ) => void;

  onDataChannel: (channel: RTCDataChannel) => void;

  onError: (message: string) => void;
}

export function startWebRTC(
  config: WebRTCManagerConfig
): () => void {
  const {
    socket,
    roomCode,
    role,
    onConnectionStateChange,
    onDataChannel,
    onError,
  } = config;

  let peerConnection: RTCPeerConnection | null = null;

  // Store ICE candidates received before the remote description.
  const pendingCandidates: RTCIceCandidateInit[] = [];

  let remoteDescriptionSet = false;
  let closed = false;

  const sendSignal = (
    eventName: string,
    data: RTCSessionDescriptionInit | RTCIceCandidateInit
  ) => {
    socket.emit(eventName, {
      code: roomCode,
      data,
    });
  };

  const setupPeerConnection = () => {
    if (peerConnection) return peerConnection;

    peerConnection = createPeerConnection({
      onIceCandidate: (candidate) => {
        sendSignal("webrtc-ice-candidate", candidate.toJSON());
      },

      onDataChannel: (channel) => {
        onDataChannel(channel);
      },

      onConnectionStateChange: (state) => {
        onConnectionStateChange(state);
      },
    });

    return peerConnection;
  };

  const flushPendingCandidates = async () => {
    if (!peerConnection) return;

    while (pendingCandidates.length > 0) {
      const candidate = pendingCandidates.shift();

      if (candidate) {
        await addIceCandidate(peerConnection, candidate);
      }
    }
  };

  const handleOffer = async (payload: SignalPayload) => {
    if (role !== "receiver" || closed) return;

    try {
      const connection = setupPeerConnection();

      const answer = await createAnswer(
        connection,
        payload.data as RTCSessionDescriptionInit
      );

      remoteDescriptionSet = true;

      await flushPendingCandidates();

      sendSignal("webrtc-answer", answer);
    } catch (error) {
      onError(
        error instanceof Error
          ? error.message
          : "Unable to process WebRTC offer."
      );
    }
  };

  const handleAnswer = async (payload: SignalPayload) => {
    if (role !== "sender" || closed || !peerConnection) return;

    try {
      await applyAnswer(
        peerConnection,
        payload.data as RTCSessionDescriptionInit
      );

      remoteDescriptionSet = true;

      await flushPendingCandidates();
    } catch (error) {
      onError(
        error instanceof Error
          ? error.message
          : "Unable to process WebRTC answer."
      );
    }
  };

  const handleIceCandidate = async (payload: SignalPayload) => {
    if (closed) return;

    try {
      const candidate = payload.data as RTCIceCandidateInit;

      if (!peerConnection || !remoteDescriptionSet) {
        pendingCandidates.push(candidate);
        return;
      }

      await addIceCandidate(peerConnection, candidate);
    } catch (error) {
      onError(
        error instanceof Error
          ? error.message
          : "Unable to add ICE candidate."
      );
    }
  };

  const handleWebRTCError = (payload: { message?: string }) => {
    if (!closed) {
        onError(payload.message || "WebRTC signaling error.");
    }
  };

  socket.on("webrtc-offer", handleOffer);
  socket.on("webrtc-answer", handleAnswer);
  socket.on("webrtc-ice-candidate", handleIceCandidate);

  socket.on("webrtc-error", handleWebRTCError);

  if (role === "sender") {
    try {
      const connection = setupPeerConnection();

      // The sender creates the DataChannel.
      const channel = connection.createDataChannel("file-transfer", {
        ordered: true,
      });

      onDataChannel(channel);

      void createOffer(connection)
        .then((offer) => {
          if (!closed) {
            sendSignal("webrtc-offer", offer);
          }
        })
        .catch((error: unknown) => {
          onError(
            error instanceof Error
              ? error.message
              : "Unable to create WebRTC offer."
          );
        });
    } catch (error) {
      onError(
        error instanceof Error
          ? error.message
          : "Unable to start WebRTC."
      );
    }
  }

  return () => {
    closed = true;

    socket.off("webrtc-offer", handleOffer);
    socket.off("webrtc-answer", handleAnswer);
    socket.off("webrtc-ice-candidate", handleIceCandidate);
    socket.off("webrtc-error", handleWebRTCError);

    closePeerConnection(peerConnection);
    peerConnection = null;
    pendingCandidates.length = 0;
    };
}
