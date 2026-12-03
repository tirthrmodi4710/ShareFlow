export interface WebRTCConfig {
  onIceCandidate: (candidate: RTCIceCandidate) => void;
  onDataChannel: (channel: RTCDataChannel) => void;
  onConnectionStateChange: (state: RTCPeerConnectionState) => void;
}

const ICE_SERVERS: RTCIceServer[] = [
  {
    urls: "stun:stun.l.google.com:19302",
  },
];

export function createPeerConnection(
  config: WebRTCConfig
): RTCPeerConnection {
  const peerConnection = new RTCPeerConnection({
    iceServers: ICE_SERVERS,
  });

  // Send discovered network candidates to the other device.
  peerConnection.onicecandidate = (event) => {
    if (event.candidate) {
      config.onIceCandidate(event.candidate);
    }
  };

  // Monitor the connection lifecycle.
  peerConnection.onconnectionstatechange = () => {
    config.onConnectionStateChange(
      peerConnection.connectionState
    );
  };

  // Receive a DataChannel created by the other device.
  peerConnection.ondatachannel = (event) => {
    config.onDataChannel(event.channel);
  };

  return peerConnection;
}

// Create the initial connection offer (sender).
export async function createOffer(
  peerConnection: RTCPeerConnection
): Promise<RTCSessionDescriptionInit> {
  const offer = await peerConnection.createOffer();

  await peerConnection.setLocalDescription(offer);

  return offer;
}

// Receive the offer and create an answer (receiver).
export async function createAnswer(
  peerConnection: RTCPeerConnection,
  offer: RTCSessionDescriptionInit
): Promise<RTCSessionDescriptionInit> {
  await peerConnection.setRemoteDescription(offer);

  const answer = await peerConnection.createAnswer();

  await peerConnection.setLocalDescription(answer);

  return answer;
}

// Apply the receiver's answer (sender).
export async function applyAnswer(
  peerConnection: RTCPeerConnection,
  answer: RTCSessionDescriptionInit
): Promise<void> {
  await peerConnection.setRemoteDescription(answer);
}

// Add a network candidate received from the other device.
export async function addIceCandidate(
  peerConnection: RTCPeerConnection,
  candidate: RTCIceCandidateInit
): Promise<void> {
  await peerConnection.addIceCandidate(candidate);
}

// Close and release the peer connection.
export function closePeerConnection(
  peerConnection: RTCPeerConnection | null
): void {
  if (peerConnection) {
    peerConnection.close();
  }
}
