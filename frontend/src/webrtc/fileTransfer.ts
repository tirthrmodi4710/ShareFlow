export interface FileTransferProgress {
  fileName: string;
  sentBytes: number;
  totalBytes: number;
  percentage: number;
  speed: number;
  remainingTime: number;
}

const CHUNK_SIZE = 64 * 1024; // 64 KB
const BUFFER_LIMIT = 1024 * 1024; // 1 MB

interface FileStartMessage {
  type: "file-start";
  fileId: string;
  name: string;
  size: number;
  mimeType: string;
  lastModified: number;
}

interface FileEndMessage {
  type: "file-end";
  fileId: string;
}

interface FileCancelMessage {
  type: "file-cancel";
  fileId: string;
  reason: string;
}

function waitForBuffer(
  channel: RTCDataChannel,
  signal: AbortSignal
): Promise<void> {
  if (signal.aborted) {
    return Promise.reject(new DOMException("Transfer cancelled.", "AbortError"));
  }

  if (channel.readyState !== "open") {
    return Promise.reject(new Error("DataChannel is not open."));
  }

  if (channel.bufferedAmount <= BUFFER_LIMIT) {
    return Promise.resolve();
  }

  channel.bufferedAmountLowThreshold = BUFFER_LIMIT;

  return new Promise((resolve, reject) => {
    const cleanup = () => {
      channel.removeEventListener("bufferedamountlow", handleLow);
      channel.removeEventListener("close", handleClose);
      channel.removeEventListener("error", handleError);
      signal.removeEventListener("abort", handleAbort);
    };

    const handleLow = () => {
      cleanup();
      resolve();
    };

    const handleClose = () => {
      cleanup();
      reject(new Error("Connection closed during file transfer."));
    };

    const handleError = () => {
      cleanup();
      reject(new Error("DataChannel error during file transfer."));
    };

    const handleAbort = () => {
      cleanup();
      reject(new DOMException("Transfer cancelled.", "AbortError"));
    };

    channel.addEventListener("bufferedamountlow", handleLow);
    channel.addEventListener("close", handleClose);
    channel.addEventListener("error", handleError);
    signal.addEventListener("abort", handleAbort);

    if (signal.aborted) {
      handleAbort();
    } else if (channel.readyState !== "open") {
      handleClose();
    } else if (channel.bufferedAmount <= BUFFER_LIMIT) {
      handleLow();
    }
  });
}


export async function sendFile(
  channel: RTCDataChannel,
  file: File,
  onProgress?: (progress: FileTransferProgress) => void,
  signal?: AbortSignal
): Promise<void> {
  if (channel.readyState !== "open") {
    throw new Error("The peer-to-peer connection is not ready.");
  }

  if (signal?.aborted) {
    throw new DOMException("Transfer cancelled.", "AbortError");
  }

  const fileId = crypto.randomUUID();
  const internalController = new AbortController();

  let cancelledRemotely = false;
  let transferStarted = false;

  const cancelMessage: FileCancelMessage = {
    type: "file-cancel",
    fileId,
    reason: "Transfer cancelled.",
  };

  const handleExternalAbort = () => {
    internalController.abort();
  };

  const handleRemoteCancel = (event: MessageEvent) => {
    if (typeof event.data !== "string") return;

    try {
      const message = JSON.parse(event.data);

      if (
        message.type === "file-cancel" &&
        message.fileId === fileId
      ) {
        cancelledRemotely = true;
        internalController.abort();
      }
    } catch {
      // Ignore messages that are not valid JSON.
    }
  };

  signal?.addEventListener("abort", handleExternalAbort);
  channel.addEventListener("message", handleRemoteCancel);

  const throwIfCancelled = () => {
    if (internalController.signal.aborted) {
      throw new DOMException("Transfer cancelled.", "AbortError");
    }
  };

  try {
    const startMessage: FileStartMessage = {
      type: "file-start",
      fileId,
      name: file.name,
      size: file.size,
      mimeType: file.type || "application/octet-stream",
      lastModified: file.lastModified,
    };

    channel.send(JSON.stringify(startMessage));
    transferStarted = true;

    let sentBytes = 0;

    const startTime = performance.now();
    let lastSampleTime = startTime;

    const samples: { time: number; bytes: number }[] = [
      { time: startTime, bytes: 0 },
    ];

    let smoothedSpeed = 0;
    let smoothedETA = 0;

    const SAMPLE_INTERVAL = 500;
    const WINDOW_SIZE = 5000;
    const SPEED_SMOOTHING = 0.25;
    const ETA_SMOOTHING = 0.20;

    for (let offset = 0; offset < file.size; offset += CHUNK_SIZE) {
      throwIfCancelled();

      await waitForBuffer(channel, internalController.signal);

      throwIfCancelled();

      if (channel.readyState !== "open") {
        throw new Error("Connection closed during file transfer.");
      }

      const chunk = await file
        .slice(offset, offset + CHUNK_SIZE)
        .arrayBuffer();

      throwIfCancelled();

      channel.send(chunk);
      sentBytes += chunk.byteLength;

      const now = performance.now();

      if (
        now - lastSampleTime >= SAMPLE_INTERVAL ||
        sentBytes === file.size
      ) {
        samples.push({
          time: now,
          bytes: sentBytes,
        });

        while (
          samples.length > 2 &&
          now - samples[1].time > WINDOW_SIZE
        ) {
          samples.shift();
        }

        const oldestSample = samples[0];
        const elapsedSeconds =
          (now - oldestSample.time) / 1000;

        if (elapsedSeconds > 0) {
          const recentSpeed =
            (sentBytes - oldestSample.bytes) / elapsedSeconds;

          if (recentSpeed > 0) {
            smoothedSpeed =
              smoothedSpeed === 0
                ? recentSpeed
                : SPEED_SMOOTHING * recentSpeed +
                  (1 - SPEED_SMOOTHING) * smoothedSpeed;

            const remainingBytes = file.size - sentBytes;
            const calculatedETA = remainingBytes / smoothedSpeed;

            smoothedETA =
              smoothedETA === 0
                ? calculatedETA
                : ETA_SMOOTHING * calculatedETA +
                  (1 - ETA_SMOOTHING) * smoothedETA;
          }
        }

        lastSampleTime = now;

        onProgress?.({
          fileName: file.name,
          sentBytes,
          totalBytes: file.size,
          percentage:
            file.size === 0
              ? 100
              : Math.round((sentBytes / file.size) * 100),
          speed: smoothedSpeed,
          remainingTime:
            sentBytes >= file.size ? 0 : smoothedETA,
        });
      }
    }

    throwIfCancelled();

    if (file.size === 0) {
      onProgress?.({
        fileName: file.name,
        sentBytes: 0,
        totalBytes: 0,
        percentage: 100,
        speed: 0,
        remainingTime: 0,
      });
    }

    await waitForBuffer(channel, internalController.signal);

    throwIfCancelled();

    if (channel.readyState !== "open") {
      throw new Error("Connection closed before transfer completed.");
    }

    const endMessage: FileEndMessage = {
      type: "file-end",
      fileId,
    };

    channel.send(JSON.stringify(endMessage));
  } catch (error) {
    if (internalController.signal.aborted) {
      // Notify the receiver only when cancellation originated locally.
      if (
        transferStarted &&
        !cancelledRemotely &&
        channel.readyState === "open"
      ) {
        try {
          channel.send(JSON.stringify(cancelMessage));
        } catch {
          // The connection may have closed during cancellation.
        }
      }

      throw new DOMException(
        cancelledRemotely
          ? "Transfer cancelled by receiver."
          : "Transfer cancelled.",
        "AbortError"
      );
    }

    throw error;
  } finally {
    signal?.removeEventListener("abort", handleExternalAbort);
    channel.removeEventListener("message", handleRemoteCancel);
  }
}
