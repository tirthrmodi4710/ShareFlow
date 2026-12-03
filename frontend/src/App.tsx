import { useCallback, useEffect, useRef, useState } from "react";
import type { DragEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { createTransferRoom } from "./services/api";
import { connectSocket, disconnectSocket } from "./services/socket";
import { Clock } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { Html5Qrcode } from "html5-qrcode";
import type { Socket } from "socket.io-client";
import { startWebRTC } from "./webrtc/webrtcManager";
import { sendFile, type FileTransferProgress } from "./webrtc/fileTransfer";
import {
  setupFileReceiver,
  cancelReceivingFile,
  type ReceivedFileProgress,
} from "./webrtc/fileReceiver";
import {
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  Cloud,
  CloudUpload,
  File,
  FileImage,
  FileText,
  FileVideo,
  Folder,
  Globe,
  LockKeyhole,
  Menu,
  Monitor,
  MousePointer2,
  QrCode,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Upload,
  Wifi,
  X,
  Zap,
} from "lucide-react";
import "./App.css";

type TransferMode = "send" | "receive";

function App() {
  const [mode, setMode] = useState<TransferMode>("send");
  const [files, setFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [roomCode, setRoomCode] = useState("");
  const [receiverCode, setReceiverCode] = useState("");
  const [connectionStatus, setConnectionStatus] = useState("idle");
  const [connectionMessage, setConnectionMessage] = useState("");
  const [roomExpiresAt, setRoomExpiresAt] = useState<number | null>(null);

  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [scannerMessage, setScannerMessage] = useState("");

  const [isSending, setIsSending] = useState(false);

  const sendAbortControllerRef = useRef<AbortController | null>(null);
  const [isReceiving, setIsReceiving] = useState(false);

  const socketRef = useRef<Socket | null>(null); 
  const [activeSocket, setActiveSocket] = useState<Socket | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const peerCleanupRef = useRef<(() => void) | null>(null);

  const [dataChannel, setDataChannel] =
    useState<RTCDataChannel | null>(null);

  const [sendProgress, setSendProgress] =
    useState<FileTransferProgress | null>(null);

  const [receivedProgress, setReceivedProgress] =
    useState<ReceivedFileProgress | null>(null);

  const [receivedFiles, setReceivedFiles] = useState<File[]>([]);

  const addFiles = useCallback((incoming: FileList | null) => {
    if (!incoming) return;

    setFiles((previous) => {
      const additions = Array.from(incoming);
      const existing = new Set(
        previous.map((file) => `${file.name}-${file.size}-${file.lastModified}`)
      );

      return [
        ...previous,
        ...additions.filter(
          (file) =>
            !existing.has(`${file.name}-${file.size}-${file.lastModified}`)
        ),
      ];
    });
  }, []);

  const waitForSocket = (socket: Socket, callback: () => void) => {
    if (socket.connected) {
      callback();
    } else {
      socket.once("connect", callback);
    }
  };
  
  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    addFiles(event.dataTransfer.files);
  };

  const removeFile = (index: number) => {
    setFiles((previous) => previous.filter((_, i) => i !== index));
  };

  const formatSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024)
      return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 * 1024 * 1024)
      return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  };

  const getFileIcon = (file: File) => {
    if (file.type.startsWith("image/")) return FileImage;
    if (file.type.startsWith("video/")) return FileVideo;
    if (file.type.startsWith("text/") || file.type.includes("pdf"))
      return FileText;
    return File;
  };

  const totalSize = files.reduce((total, file) => total + file.size, 0);

  const scrollToTransfer = () => {
    document.getElementById("transfer")?.scrollIntoView({
      behavior: "smooth",
    });
    setMobileMenu(false);
  };

  const handleCreateRoom = async () => {
    try {
      setConnectionStatus("creating");
      setConnectionMessage("Creating your sharing room...");

      const result = await createTransferRoom();

      if (!result.data) {
        throw new Error("Room details were not returned.");
      }

      const { code, hostToken, expiresAt } = result.data;

      setRoomCode(code);
      setRoomExpiresAt(expiresAt);

      const socket = connectSocket();

      socketRef.current = socket;
      setActiveSocket(socket);

      waitForSocket(socket, () => {
        socket.emit(
          "join-room",
          {
            code,
            role: "sender",
            hostToken,
          },
          (ack: {
            success: boolean;
            message?: string;
            peerConnected?: boolean;
          }) => {
            if (ack.success) {
              setConnectionStatus("waiting");
              setConnectionMessage(
                ack.peerConnected
                  ? "Receiver found. Establishing peer-to-peer connection..."
                  : "Your room is ready! Waiting for another device..."
              );

              if (ack.peerConnected) {
                startPeerConnection(socket, "sender", code);
              }
            } else {
              setConnectionStatus("error");
              setConnectionMessage(
                ack.message || "Unable to join the room."
              );
            }
          }
        );
      });

      socket.once("connect_error", () => {
        setConnectionStatus("error");
        setConnectionMessage("Unable to connect to the server.");
      });
    } catch (error) {
      setConnectionStatus("error");
      setConnectionMessage(
        error instanceof Error
          ? error.message
          : "Something went wrong while creating the room."
      );
    }
  };

  const handleJoinRoom = () => {
    const code = receiverCode.trim().toUpperCase();

    if (!/^[A-HJ-NP-Z2-9]{8}$/.test(code)) {
      setConnectionStatus("error");
      setConnectionMessage("Please enter a valid 8-character room code.");
      return;
    }

    setConnectionStatus("connecting");
    setConnectionMessage("Connecting to the sharing room...");

    const socket = connectSocket();

    socketRef.current = socket;
    setActiveSocket(socket);

    waitForSocket(socket, () => {
      socket.emit(
        "join-room",
        {
          code,
          role: "receiver",
        },
        (ack: {
          success: boolean;
          message?: string;
          peerConnected?: boolean;
        }) => {
          if (ack.success) {
            setRoomCode(code);

            if (ack.peerConnected) {
              setConnectionStatus("connecting");
              setConnectionMessage("Sender found. Establishing peer-to-peer connection...");

              startPeerConnection(socket, "receiver", code);
            } else {
              setConnectionStatus("waiting");
              setConnectionMessage("Joined the room. Waiting for the sender...");
            }
          } else {
            setConnectionStatus("error");
            setConnectionMessage(
              ack.message || "Unable to join the room."
            );
            disconnectSocket();
            socketRef.current = null;
            setActiveSocket(null);
          }
        }
      );
    });

    socket.once("connect_error", () => {
      setConnectionStatus("error");
      setConnectionMessage("Unable to connect to the server.");
    });
  };
  
  const startPeerConnection = (
    socket: Socket,
    role: "sender" | "receiver",
    code: string
  ) => {
    if (!code) {
      setConnectionMessage("Room code is missing.");
      return;
    }

    setConnectionStatus("connecting");
    setConnectionMessage("Establishing secure peer-to-peer connection...");

    peerCleanupRef.current = startWebRTC({
      socket,
      roomCode: code,
      role,

      onConnectionStateChange: (state) => {
        console.log("WebRTC connection state:", state);

        if (state === "connected") {
          setConnectionStatus("connected");
          setConnectionMessage("Direct peer-to-peer connection established!");
        } else if (state === "connecting") {
          setConnectionStatus("connecting");
          setConnectionMessage("Connecting devices...");
        } else if (state === "failed") {
          setConnectionStatus("error");
          setConnectionMessage(
            "Direct connection failed. TURN server support may be needed."
          );
        } else if (state === "disconnected") {
          setConnectionStatus("waiting");
          setConnectionMessage("Peer connection interrupted.");
        } else if (state === "closed") {
          setConnectionStatus("waiting");
          setConnectionMessage("Peer connection closed.");
        }
      },

      onDataChannel: (channel) => {
      console.log("WebRTC DataChannel created:", channel.label);

      setDataChannel(channel);

      channel.onopen = () => {
        console.log("WebRTC DataChannel is open.");

        setConnectionStatus("connected");
        setConnectionMessage("Peer-to-peer connection established. Ready to transfer files.");
      };

      channel.onclose = () => {
        console.log("WebRTC DataChannel closed.");

        setDataChannel(null);
        setConnectionStatus("disconnected");
        setConnectionMessage("File transfer connection closed.");
      };

      channel.onerror = (event) => {
        console.error("DataChannel error:", event);
        setConnectionMessage("A file transfer connection error occurred.");
      };
    },

      onError: (message) => {
        console.error("WebRTC error:", message);
        setConnectionStatus("error");
        setConnectionMessage(message);
      },
    });
  };

  const handleSendFiles = async () => {
    if (!dataChannel || dataChannel.readyState !== "open") {
      setConnectionMessage("No active peer-to-peer connection.");
      return;
    }

    if (files.length === 0) {
      setConnectionMessage("Please select at least one file.");
      return;
    }

    const controller = new AbortController();
    sendAbortControllerRef.current = controller;

    setIsSending(true);
    setSendProgress(null);

    try {
      for (const file of files) {
        if (controller.signal.aborted) {
          break;
        }

        await sendFile(
          dataChannel,
          file,
          (progress) => {
            setSendProgress(progress);
          },
          controller.signal
        );
      }

      if (controller.signal.aborted) {
        setConnectionMessage("File transfer cancelled.");
      } else {
        setConnectionMessage("All files sent successfully!");
      }
    } catch (error) {
      if (controller.signal.aborted) {
        setConnectionMessage("File transfer cancelled.");
      } else {
        console.error("File sending error:", error);

        setConnectionMessage(
          error instanceof Error ? error.message : "File transfer failed."
        );
      }
    } finally {
      sendAbortControllerRef.current = null;
      setIsSending(false);
    }
  };

  const handleCancelSending = () => {
    if (!sendAbortControllerRef.current) return;

    sendAbortControllerRef.current.abort();
  };

  const downloadReceivedFile = (file: File) => {
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");

    link.href = url;
    link.download = file.name;
    document.body.appendChild(link);
    link.click();
    link.remove();

    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleCancelReceiving = () => {
    if (!dataChannel) return;

    const cancelled = cancelReceivingFile(dataChannel);

    if (cancelled) {
      setIsReceiving(false);
      setReceivedProgress(null);
      setConnectionMessage("File receiving cancelled.");
    }
  };

  useEffect(() => {
    if (!activeSocket) return;

    const handlePeerJoined = () => {
      setConnectionStatus("connected");
      setConnectionMessage("Another device has joined your room!");

      const role = mode === "send" ? "sender" : "receiver";

      startPeerConnection(activeSocket, role, roomCode);
    };

    const handlePeerLeft = () => {
      setConnectionStatus("waiting");
      setConnectionMessage("The other device has disconnected.");
    };

    const handleRoomClosed = () => {
      setConnectionStatus("error");
      setConnectionMessage("The sender has closed the room.");
    };

    const handleRoomExpired = () => {
      setConnectionStatus("expired");
      setConnectionMessage("This sharing room has expired.");
    };

    activeSocket.on("peer-joined", handlePeerJoined);
    activeSocket.on("peer-left", handlePeerLeft);
    activeSocket.on("room-closed", handleRoomClosed);
    activeSocket.on("room-expired", handleRoomExpired);

    return () => {
      activeSocket.off("peer-joined", handlePeerJoined);
      activeSocket.off("peer-left", handlePeerLeft);
      activeSocket.off("room-closed", handleRoomClosed);
      activeSocket.off("room-expired", handleRoomExpired);
    };
  }, [activeSocket, roomCode, mode]);

  useEffect(() => {
    return () => {
      peerCleanupRef.current?.();
      peerCleanupRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!dataChannel) return;

    const cleanup = setupFileReceiver(
      dataChannel,

      // Live receiving progress
      (progress) => {
        setReceivedProgress(progress);
        setIsReceiving(Boolean(progress.fileName));
      },

      // File received successfully
      (file) => {
        setReceivedFiles((previous) => [...previous, file]);
        setReceivedProgress(null);
        setIsReceiving(false);
        setConnectionMessage(`Successfully received ${file.name}`);
      },

      // Transfer error or cancellation
      (error) => {
        setIsReceiving(false);
        setReceivedProgress(null);
        setConnectionMessage(error);
      },

      // Sender cancelled the transfer
      () => {
        setIsReceiving(false);
        setReceivedProgress(null);
        setConnectionMessage("Sender cancelled the transfer.");
      }
    );

    return cleanup;
  }, [dataChannel]);

  useEffect(() => {
    if (!isScannerOpen) return;

    const scanner = new Html5Qrcode("shareflow-qr-reader");
    let isActive = true;
    let hasScanned = false;

    const stopScanner = async () => {
      try {
        if (scanner.isScanning) {
          await scanner.stop();
        }
      } catch (error) {
        console.error("Error stopping QR scanner:", error);
      }

      try {
        scanner.clear();
      } catch {
        // Scanner may already have been cleared.
      }
    };

    scanner
      .start(
        { facingMode: "environment" },
        {
          fps: 10,
          qrbox: { width: 220, height: 220 },
        },
        (decodedText) => {
          if (!isActive || hasScanned) return;

          const code = decodedText.trim().toUpperCase();

          if (!/^[A-HJ-NP-Z2-9]{8}$/.test(code)) {
            setScannerMessage(
              "This QR code is not a valid ShareFlow room code. Try again."
            );
            return;
          }

          hasScanned = true;

          setReceiverCode(code);
          setScannerMessage("");
          setIsScannerOpen(false);
          setConnectionStatus("idle");
          setConnectionMessage("QR code scanned successfully. Click Join Sharing Room.");
        },
        () => {
          // Ignore normal frame-by-frame QR detection errors.
        }
      )
      .catch((error) => {
        if (isActive) {
          console.error("QR scanner error:", error);
          setScannerMessage(
            "Unable to access the camera. Please allow camera permission and try again."
          );
        }
      });

    return () => {
      isActive = false;
      void stopScanner();
    };
  }, [isScannerOpen]);

  const formatRemainingTime = (seconds: number): string => {
    if (!Number.isFinite(seconds) || seconds <= 0) {
      return "Calculating...";
    }

    const totalSeconds = Math.ceil(seconds);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const remainingSeconds = totalSeconds % 60;

    if (hours > 0) {
      return `${hours}h ${minutes}m`;
    }

    if (minutes > 0) {
      return `${minutes}m ${remainingSeconds}s`;
    }

    return `${remainingSeconds}s`;
  };

  return (
    <div className="app-shell">
      <div className="ambient ambient-one" />
      <div className="ambient ambient-two" />
      <div className="ambient ambient-three" />
      <div className="grid-background" />

      {/* Navigation */}
      <header className="navbar">
        <a href="#home" className="brand" aria-label="ShareFlow Home">
          <img
            src="/full-logo-dark-transparent.png"
            alt="ShareFlow"
            className="brand-logo"
          />
        </a>

        <nav className={`nav-links ${mobileMenu ? "nav-open" : ""}`}>
          <a href="#home" onClick={() => setMobileMenu(false)}>Home</a>
          <a href="#how-it-works" onClick={() => setMobileMenu(false)}>How it works</a>
          <a href="#security" onClick={() => setMobileMenu(false)}>Security</a>
          <a href="#about" onClick={() => setMobileMenu(false)}>About</a>
          <button className="mobile-nav-cta" onClick={scrollToTransfer}>
            Start sharing <ArrowRight size={16} />
          </button>
        </nav>

        <button className="nav-cta" onClick={scrollToTransfer}>
          Start sharing <ArrowUpRight size={16} />
        </button>

        <button
          className="menu-toggle"
          onClick={() => setMobileMenu(!mobileMenu)}
          aria-label="Toggle navigation"
        >
          {mobileMenu ? <X /> : <Menu />}
        </button>
      </header>

      <main id="home">
        {/* Hero */}
        <section className="hero-section">
          <motion.div
            className="hero-content"
            initial={{ opacity: 0, y: 35 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, ease: "easeOut" }}
          >
            <motion.div
              className="announcement"
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: 0.2 }}
            >
              <Sparkles size={14} />
              <span>Simple. Secure. Seamless.</span>
              <ArrowRight size={13} />
            </motion.div>

            <h1>
              Your files.
              <br />
              Your devices.
              <br />
              <span className="gradient-text">Your connection.</span>
            </h1>

            <p className="hero-description">
              Move files between your devices effortlessly.
              No complicated uploads. No unnecessary cloud storage.
              Just seamless sharing.
            </p>

            <div className="hero-actions">
              <button className="primary-button" onClick={scrollToTransfer}>
                Start sharing <ArrowRight size={18} />
              </button>
              <a href="#how-it-works" className="secondary-button">
                Explore how it works <ArrowDownToLine size={17} />
              </a>
            </div>

            <div className="hero-trust">
              <div className="trust-item">
                <ShieldCheck size={17} />
                <span>Privacy focused</span>
              </div>
              <div className="trust-item">
                <Zap size={17} />
                <span>Direct transfers</span>
              </div>
              <div className="trust-item">
                <Globe size={17} />
                <span>Cross-platform</span>
              </div>
            </div>
          </motion.div>

          {/* Animated illustration */}
          <motion.div
            className="hero-visual"
            initial={{ opacity: 0, x: 40 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 1, delay: 0.3 }}
          >
            <div className="orbit orbit-one" />
            <div className="orbit orbit-two" />

            <motion.div
              className="floating-card device-card device-left"
              animate={{ y: [0, -12, 0] }}
              transition={{ duration: 5, repeat: Infinity, ease: "easeInOut" }}
            >
              <div className="device-icon phone-icon">
                <Smartphone size={30} />
              </div>
              <span>Mobile</span>
              <small>Ready to share</small>
              <span className="device-status"><i /> Connected</span>
            </motion.div>

            <motion.div
              className="central-transfer"
              animate={{ scale: [1, 1.035, 1] }}
              transition={{ duration: 4, repeat: Infinity }}
            >
              <div className="central-glow" />
              <div className="central-icon">
                <ArrowLeftRight size={48} />
              </div>
              <span>ShareFlow</span>
              <small>Peer-to-peer sharing</small>
            </motion.div>

            <motion.div
              className="floating-card device-card device-right"
              animate={{ y: [0, 12, 0] }}
              transition={{ duration: 5, delay: 0.5, repeat: Infinity, ease: "easeInOut" }}
            >
              <div className="device-icon laptop-icon">
                <Monitor size={30} />
              </div>
              <span>Laptop</span>
              <small>Ready to receive</small>
              <span className="device-status"><i /> Connected</span>
            </motion.div>

            <motion.div
              className="floating-file file-one"
              animate={{ y: [-5, -18, -5], rotate: [-5, 5, -5] }}
              transition={{ duration: 4, repeat: Infinity }}
            >
              <FileImage size={22} />
            </motion.div>
            <motion.div
              className="floating-file file-two"
              animate={{ y: [5, -8, 5], rotate: [5, -5, 5] }}
              transition={{ duration: 4.5, repeat: Infinity }}
            >
              <FileVideo size={22} />
            </motion.div>
            <motion.div
              className="floating-file file-three"
              animate={{ y: [-4, 8, -4] }}
              transition={{ duration: 5, repeat: Infinity }}
            >
              <FileText size={22} />
            </motion.div>
          </motion.div>
        </section>

        {/* Transfer workspace */}
        <section id="transfer" className="transfer-section">
          <motion.div
            className="section-heading"
            initial={{ opacity: 0, y: 25 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
          >
            <span className="eyebrow">YOUR TRANSFER SPACE</span>
            <h2>Sharing starts <span className="gradient-text">here.</span></h2>
            <p>Choose what you want to do and let's get connected.</p>
          </motion.div>

          <motion.div
            className="transfer-panel"
            initial={{ opacity: 0, y: 35 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6 }}
          >
            <div className="transfer-tabs">
              <button
                className={mode === "send" ? "tab active-tab" : "tab"}
                onClick={() => setMode("send")}
              >
                <Upload size={17} /> Send files
              </button>
              <button
                className={mode === "receive" ? "tab active-tab" : "tab"}
                onClick={() => setMode("receive")}
              >
                <ArrowDownToLine size={17} /> Receive files
              </button>
            </div>

            <AnimatePresence mode="wait">
              {mode === "send" ? (
                <motion.div
                  key="send"
                  className="transfer-content"
                  initial={{ opacity: 0, x: 15 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -15 }}
                  transition={{ duration: 0.25 }}
                >
                  <div
                    className={`upload-zone ${dragging ? "drag-active" : ""}`}
                    onDragOver={(event) => {
                      event.preventDefault();
                      setDragging(true);
                    }}
                    onDragLeave={() => setDragging(false)}
                    onDrop={handleDrop}
                    onClick={() => inputRef.current?.click()}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        inputRef.current?.click();
                      }
                    }}
                  >
                    <input
                      ref={inputRef}
                      type="file"
                      multiple
                      hidden
                      onChange={(event) => {
                        addFiles(event.target.files);
                        event.target.value = "";
                      }}
                    />
                    <motion.div
                      className="upload-icon"
                      animate={{ y: [0, -7, 0] }}
                      transition={{ duration: 2.5, repeat: Infinity }}
                    >
                      <CloudUpload size={38} />
                    </motion.div>
                    <h3>Drop your files here</h3>
                    <p>Drag and drop your files or browse your device</p>
                    <span className="browse-button">
                      <Folder size={16} /> Browse files
                    </span>
                    <small>File selection is local to this browser preview.</small>
                  </div>

                  <AnimatePresence>
                    {files.length > 0 && (
                      <motion.div
                        className="file-list"
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: "auto" }}
                        exit={{ opacity: 0, height: 0 }}
                      >
                        <div className="file-list-header">
                          <span>{files.length} selected file(s)</span>
                          <button onClick={(event) => {
                            event.stopPropagation();
                            setFiles([]);
                          }}>Clear all</button>
                        </div>
                        {files.map((file, index) => {
                          const Icon = getFileIcon(file);
                          return (
                            <motion.div
                              className="file-row"
                              key={`${file.name}-${file.lastModified}-${index}`}
                              initial={{ opacity: 0, x: -10 }}
                              animate={{ opacity: 1, x: 0 }}
                            >
                              <Icon size={20} />
                              <div className="file-info">
                                <span>{file.name}</span>
                                <small>{formatSize(file.size)}</small>
                              </div>
                              <button
                                aria-label={`Remove ${file.name}`}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  removeFile(index);
                                }}
                              >
                                <X size={17} />
                              </button>
                            </motion.div>
                          );
                        })}
                        <div className="selection-total">
                          <span>Total selected</span>
                          <strong>{formatSize(totalSize)}</strong>
                        </div>
                        <p className="preview-note">
                          Your files are ready for secure peer-to-peer sharing.
                        </p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                  {files.length > 0 && (
                    <button
                      className="primary-button"
                      onClick={handleCreateRoom}
                      disabled={connectionStatus === "creating"}
                    >
                      {connectionStatus === "creating"
                        ? "Creating Room..."
                        : "Create Sharing Room"}
                    </button>
                  )}

                  {roomCode && (
                    <div className="room-result">
                      <p>Share this room code or let the receiver scan the QR code</p>

                      <h2>{roomCode}</h2>

                      <div className="room-qr">
                        <QRCodeSVG
                          value={roomCode}
                          size={180}
                          level="M"
                          includeMargin
                        />
                        <small>Scan this QR code to join the room</small>
                      </div>

                      {roomExpiresAt && (
                        <small>
                          Room expires at: {new Date(roomExpiresAt).toLocaleTimeString()}
                        </small>
                      )}
                    </div>
                  )}

                  {roomCode && files.length > 0 && (
                    isSending ? (
                      <button
                        className="cancel-button"
                        onClick={handleCancelSending}
                        type="button"
                      >
                        <X size={17} />
                        Cancel Transfer
                      </button>
                    ) : (
                      <button
                        className="primary-button"
                        onClick={handleSendFiles}
                        disabled={!dataChannel || dataChannel.readyState !== "open"}
                      >
                        <Upload size={17} />
                        Send Files
                      </button>
                    )
                  )}
                 
                  {sendProgress && (
                    <div className="transfer-progress">
                      <div className="progress-details">
                        <span>{sendProgress.fileName}</span>
                        <strong>{sendProgress.percentage}%</strong>
                      </div>

                      <div className="progress-track">
                        <div
                          className="progress-fill"
                          style={{ width: `${sendProgress.percentage}%` }}
                        />
                      </div>

                      <div className="progress-stats">
                        <span>
                          {formatSize(sendProgress.sentBytes)} /{" "}
                          {formatSize(sendProgress.totalBytes)}
                        </span>

                        <span>
                          {sendProgress.speed > 0
                            ? `${(sendProgress.speed / (1024 * 1024)).toFixed(2)} MB/s`
                            : "Calculating speed..."}
                        </span>
                      </div>

                      <div className="remaining-time">
                        <Clock size={15} />

                        <span>
                          {sendProgress.sentBytes >= sendProgress.totalBytes
                            ? "Finishing transfer..."
                            : sendProgress.remainingTime > 0
                              ? `About ${formatRemainingTime(sendProgress.remainingTime)} remaining`
                              : "Calculating remaining time..."}
                        </span>
                      </div>
                    </div>
                  )}

                  {connectionMessage && (
                    <p className="connection-message" role="status">
                      {connectionMessage}
                    </p>
                  )}

                  {receivedProgress && (
                    <div className="transfer-progress">
                      <div className="progress-details">
                        <span>{receivedProgress.fileName}</span>
                        <strong>{receivedProgress.percentage}%</strong>
                      </div>

                      <div className="progress-track">
                        <div
                          className="progress-fill"
                          style={{ width: `${receivedProgress.percentage}%` }}
                        />
                      </div>

                      <small>
                        {formatSize(receivedProgress.receivedBytes)} /{" "}
                        {formatSize(receivedProgress.totalBytes)}
                      </small>
                    </div>
                  )}

                  {isReceiving && (
                    <button
                      className="cancel-button"
                      onClick={handleCancelReceiving}
                      type="button"
                    >
                      <X size={17} />
                      Cancel Receiving
                    </button>
                  )}

                  {receivedFiles.length > 0 && (
                    <div className="received-files">
                      <h4>Received Files ({receivedFiles.length})</h4>

                      {receivedFiles.map((file, index) => (
                        <div
                          className="received-file-row"
                          key={`${file.name}-${file.lastModified}-${index}`}
                        >
                          <div className="file-info">
                            <span>{file.name}</span>
                            <small>{formatSize(file.size)}</small>
                          </div>

                          <button
                            onClick={() => downloadReceivedFile(file)}
                            aria-label={`Download ${file.name}`}
                          >
                            <ArrowDownToLine size={17} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                </motion.div>
              ) : (
                
                <motion.div
                  className="receive-content"
                  initial={{ opacity: 0, y: 15 }}
                  animate={{ opacity: 1, y: 0 }}
                >
                  <div className="receive-icon">
                    <QrCode size={32} />
                  </div>

                  <h3>Receive Files</h3>

                  <p>
                    Enter the 8-character sharing code provided by the sender.
                  </p>

                  <input
                    className="room-code-input"
                    type="text"
                    maxLength={8}
                    value={receiverCode}
                    onChange={(e) =>
                      setReceiverCode(e.target.value.toUpperCase())
                    }
                    placeholder="ENTER CODE"
                  />

                  <button
                    type="button"
                    className="scan-qr-button"
                    onClick={() => {
                      setScannerMessage("");
                      setIsScannerOpen(true);
                    }}
                    disabled={isScannerOpen}
                  >
                    <QrCode size={17} />
                    Scan QR Code
                  </button>

                  {isScannerOpen && (
                    <div className="qr-scanner-wrapper">
                      <div id="shareflow-qr-reader" />

                      <button
                        type="button"
                        className="cancel-button"
                        onClick={() => {
                          setIsScannerOpen(false);
                          setScannerMessage("");
                        }}
                      >
                        <X size={17} />
                        Close Scanner
                      </button>
                    </div>
                  )}

                  {scannerMessage && (
                    <p className="connection-message" role="alert">
                      {scannerMessage}
                    </p>
                  )}

                  <button
                    className="primary-button"
                    onClick={handleJoinRoom}
                    disabled={connectionStatus === "connecting"}
                  >
                    {connectionStatus === "connecting"
                      ? "Connecting..."
                      : "Join Sharing Room"}
                  </button>

                  {/* Connection message */}
                  {connectionMessage && (
                    <p className="connection-message" role="status">
                      {connectionMessage}
                    </p>
                  )}

                  {/* Receiving progress */}
                  {isReceiving && receivedProgress && (
                    <div className="receive-progress-card">
                      <div className="receive-progress-header">
                        <span>{receivedProgress.fileName}</span>
                        <strong>{Math.round(receivedProgress.percentage)}%</strong>
                      </div>

                      <div className="progress-track">
                        <motion.div
                          className="progress-fill"
                          initial={{ width: 0 }}
                          animate={{
                            width: `${receivedProgress.percentage}%`,
                          }}
                          transition={{ duration: 0.3 }}
                        />
                      </div>

                      <div className="progress-stats">
                        <span>
                          {formatSize(receivedProgress.receivedBytes)} /{" "}
                          {formatSize(receivedProgress.totalBytes)}
                        </span>
                      </div>

                      <button
                        className="cancel-button"
                        onClick={handleCancelReceiving}
                        type="button"
                      >
                        <X size={17} />
                        Cancel Receiving
                      </button>
                    </div>
                  )}

                  {/* Received files */}
                  {receivedFiles.length > 0 && (
                    <div className="received-files">
                      <h4>Received Files ({receivedFiles.length})</h4>

                      {receivedFiles.map((file, index) => (
                        <div
                          className="received-file-row"
                          key={`${file.name}-${file.lastModified}-${index}`}
                        >
                          <div className="file-info">
                            <span>{file.name}</span>
                            <small>{formatSize(file.size)}</small>
                          </div>

                          <button
                            onClick={() => downloadReceivedFile(file)}
                            aria-label={`Download ${file.name}`}
                          >
                            <ArrowDownToLine size={17} />
                            Download
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </motion.div>

              )}
            </AnimatePresence>
          </motion.div>
        </section>

        {/* How it works */}
        <section id="how-it-works" className="how-section">
          <div className="section-heading">
            <span className="eyebrow">SIMPLE BY DESIGN</span>
            <h2>Three steps. <span className="gradient-text">That's it.</span></h2>
            <p>We keep file sharing simple, so you can focus on what matters.</p>
          </div>

          <div className="steps-grid">
            {[
              {
                number: "01",
                icon: MousePointer2,
                title: "Choose your files",
                description: "Select the photos, videos and documents you want to share.",
              },
              {
                number: "02",
                icon: QrCode,
                title: "Connect devices",
                description: "Pair your devices through a QR code or a secure joining code.",
              },
              {
                number: "03",
                icon: ArrowLeftRight,
                title: "Transfer directly",
                description: "Send files through an encrypted peer-to-peer connection.",
              },
            ].map((step, index) => (
              <motion.div
                className="step-card"
                key={step.number}
                initial={{ opacity: 0, y: 30 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: index * 0.15 }}
                whileHover={{ y: -7 }}
              >
                <span className="step-number">{step.number}</span>
                <div className="step-icon"><step.icon size={28} /></div>
                <h3>{step.title}</h3>
                <p>{step.description}</p>
                <ArrowUpRight className="step-arrow" size={20} />
              </motion.div>
            ))}
          </div>
        </section>

        {/* Security */}
        <section id="security" className="security-section">
          <div className="security-card">
            <div className="security-content">
              <span className="eyebrow">PRIVACY MATTERS</span>
              <h2>Your files belong to you. <span className="gradient-text">Always.</span></h2>
              <p>
                ShareFlow is being designed around private device-to-device
                transfers. Your files won't need permanent cloud storage.
              </p>
              <div className="security-points">
                <div><ShieldCheck size={19} /> Encrypted connections</div>
                <div><LockKeyhole size={19} /> Receiver approval</div>
                <div><Cloud size={19} /> No permanent file storage</div>
              </div>
              <small>
                Security features will be implemented and verified
                before public launch.
              </small>
            </div>
            <div className="security-visual">
              <motion.div
                className="shield-glow"
                animate={{ scale: [1, 1.08, 1], opacity: [0.6, 1, 0.6] }}
                transition={{ duration: 3, repeat: Infinity }}
              />
              <ShieldCheck size={112} strokeWidth={1.1} />
              <span>Privacy by design</span>
            </div>
          </div>
        </section>

        {/* About */}
        <section id="about" className="about-section">
          <div className="about-icon"><Wifi size={27} /></div>
          <span className="eyebrow">THE SHAREFLOW VISION</span>
          <h2>Sharing should be <span className="gradient-text">effortless.</span></h2>
          <p>
            A better way to move your files between the devices you use
            every day. Simple, private and built with care.
          </p>
        </section>
      </main>

      {/* Footer */}
      <footer className="footer">
        <a href="#home" className="brand footer-brand" aria-label="ShareFlow Home">
          <img
            src="/full-logo-dark-transparent.png"
            alt="ShareFlow"
            className="footer-brand-logo"
          />
        </a>
        <span>© {new Date().getFullYear()} ShareFlow. Built for seamless sharing.</span>
        <a href="#home" className="back-top" aria-label="Back to top">
          <img src="/primary-icon.png" alt="Back to top" />
        </a>
      </footer>
    </div>
  );
}

export default App;
