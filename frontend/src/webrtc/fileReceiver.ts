
export interface ReceivedFileProgress {
  fileName: string;
  receivedBytes: number;
  totalBytes: number;
  percentage: number;
}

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

interface ReceivingFile {
  fileId: string;
  name: string;
  size: number;
  mimeType: string;
  lastModified: number;
  chunks: ArrayBuffer[];
  receivedBytes: number;
}

const receiverCancelHandlers = new WeakMap<
  RTCDataChannel,
  () => void
>();

export function cancelReceivingFile(
  channel: RTCDataChannel
): boolean {
  const cancel = receiverCancelHandlers.get(channel);

  if (!cancel) return false;

  cancel();
  return true;
}

export function setupFileReceiver(
  channel: RTCDataChannel,
  onProgress?: (progress: ReceivedFileProgress) => void,
  onComplete?: (file: File) => void,
  onError?: (message: string) => void,
  onCancel?: (fileId: string) => void
): () => void {
  let currentFile: ReceivingFile | null = null;
  let disposed = false;

  channel.binaryType = "arraybuffer";

  // Receiver cancels the current transfer.
  const handleLocalCancel = () => {
    if (!currentFile) return;

    const cancelledFile = currentFile;

    currentFile = null;

    try {
      if (channel.readyState === "open") {
        const message: FileCancelMessage = {
          type: "file-cancel",
          fileId: cancelledFile.fileId,
          reason: "Receiver cancelled the transfer.",
        };

        channel.send(JSON.stringify(message));
      }
    } catch (error) {
      console.error("Unable to notify sender about cancellation:", error);
    }

    onProgress?.({
      fileName: "",
      receivedBytes: 0,
      totalBytes: 0,
      percentage: 0,
    });

    onError?.("File receiving cancelled.");
  };

  receiverCancelHandlers.set(channel, handleLocalCancel);

  // Handle incoming text messages.
  const handleMessage = (event: MessageEvent) => {
    if (disposed) return;

    try {
      if (typeof event.data === "string") {
        const message = JSON.parse(event.data) as
          | FileStartMessage
          | FileEndMessage
          | FileCancelMessage;

        // Sender cancelled the transfer.
        if (message.type === "file-cancel") {
          if (currentFile?.fileId === message.fileId) {
            const cancelledFileName = currentFile.name;

            currentFile = null;

            onProgress?.({
              fileName: "",
              receivedBytes: 0,
              totalBytes: 0,
              percentage: 0,
            });

            onCancel?.(message.fileId);
            onError?.(`Sender cancelled ${cancelledFileName}.`);
          }

          return;
        }

        // Sender started a new file.
        if (message.type === "file-start") {
          if (
            !message.fileId ||
            typeof message.name !== "string" ||
            !Number.isSafeInteger(message.size) ||
            message.size < 0 ||
            typeof message.mimeType !== "string" ||
            !Number.isFinite(message.lastModified)
          ) {
            throw new Error("Invalid file metadata received.");
          }

          if (currentFile) {
            throw new Error(
              "Another file transfer is already in progress."
            );
          }

          currentFile = {
            fileId: message.fileId,
            name: message.name,
            size: message.size,
            mimeType: message.mimeType,
            lastModified: message.lastModified,
            chunks: [],
            receivedBytes: 0,
          };

          onProgress?.({
            fileName: currentFile.name,
            receivedBytes: 0,
            totalBytes: currentFile.size,
            percentage: currentFile.size === 0 ? 100 : 0,
          });

          return;
        }

        // Sender completed the file.
        if (message.type === "file-end") {
          if (!currentFile || message.fileId !== currentFile.fileId) {
            throw new Error("Unexpected file completion message.");
          }

          if (currentFile.receivedBytes !== currentFile.size) {
            throw new Error(
              "Received file size does not match original size."
            );
          }

          const completedFile = new File(
            currentFile.chunks,
            currentFile.name,
            {
              type: currentFile.mimeType,
              lastModified: currentFile.lastModified,
            }
          );

          currentFile = null;
          onComplete?.(completedFile);

          return;
        }

        throw new Error("Unknown file transfer message.");
      }

      // Handle incoming binary chunks.
      if (!currentFile) {
        throw new Error("Received file data without file metadata.");
      }

      if (event.data instanceof ArrayBuffer) {
        handleBinaryChunk(event.data);
        return;
      }

      if (event.data instanceof Blob) {
        void event.data
          .arrayBuffer()
          .then((buffer) => {
            if (!disposed) handleBinaryChunk(buffer);
          })
          .catch(() => {
            onError?.("Unable to read received file data.");
          });

        return;
      }

      throw new Error("Unsupported file data format.");
    } catch (error) {
      onError?.(
        error instanceof Error
          ? error.message
          : "Unable to receive file."
      );
    }
  };

  // Process received binary data.
  const handleBinaryChunk = (chunk: ArrayBuffer) => {
    if (disposed || !currentFile) {
      return;
    }

    if (
      currentFile.receivedBytes + chunk.byteLength >
      currentFile.size
    ) {
      currentFile = null;
      onError?.("Received more data than the original file size.");
      return;
    }

    currentFile.chunks.push(chunk);
    currentFile.receivedBytes += chunk.byteLength;

    onProgress?.({
      fileName: currentFile.name,
      receivedBytes: currentFile.receivedBytes,
      totalBytes: currentFile.size,
      percentage:
        currentFile.size === 0
          ? 100
          : Math.round(
              (currentFile.receivedBytes / currentFile.size) * 100
            ),
    });
  };

  // Handle connection closure.
  const handleChannelClose = () => {
    if (currentFile) {
      currentFile = null;

      onProgress?.({
        fileName: "",
        receivedBytes: 0,
        totalBytes: 0,
        percentage: 0,
      });

      onError?.(
        "Connection closed before the file was completely received."
      );
    }
  };

  channel.addEventListener("message", handleMessage);
  channel.addEventListener("close", handleChannelClose);

  // Cleanup.
  return () => {
    disposed = true;

    channel.removeEventListener("message", handleMessage);
    channel.removeEventListener("close", handleChannelClose);

    receiverCancelHandlers.delete(channel);
    currentFile = null;
  };
}
