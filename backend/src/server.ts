import express from "express";
import cors from "cors";
import { createServer } from "node:http";
import { Server } from "socket.io";
import dotenv from "dotenv";

import roomRoutes from "./routes/room.routes.js";
import { registerRoomSignaling } from "./signaling/room.signaling.js";
import { roomService } from "./services/room.service.js";

dotenv.config();

const app = express();

const PORT = Number(process.env.PORT) || 3001;
const CLIENT_URL =
  process.env.CLIENT_URL || "http://localhost:5173";

const httpServer = createServer(app);

app.disable("x-powered-by");

app.use(
  cors({
    origin: CLIENT_URL,
    methods: ["GET", "POST"],
    credentials: true,
  })
);

app.use(express.json({ limit: "1mb" }));

const io = new Server(httpServer, {
  cors: {
    origin: CLIENT_URL,
    methods: ["GET", "POST"],
    credentials: true,
  },
});

// Health check
app.get("/api/health", (_req, res) => {
  res.status(200).json({
    status: "ok",
    service: "ShareFlow Backend",
    timestamp: new Date().toISOString(),
  });
});

// Transfer room routes
app.use("/api/rooms", roomRoutes);

// Register Socket.IO events
registerRoomSignaling(io);

// Clean up expired rooms every 30 seconds
const cleanupInterval = setInterval(() => {
  const expiredCodes = roomService.cleanupExpiredRooms();

  for (const code of expiredCodes) {
    io.to(code).emit("room-expired", {
      message: "This transfer room has expired",
    });

    io.in(code).socketsLeave(code);
  }
}, 30_000);

cleanupInterval.unref();

// Start server
httpServer.listen(PORT, "0.0.0.0", () => {
  console.log("------------------------------------");
  console.log("       ShareFlow Backend");
  console.log("------------------------------------");
  console.log(`Server: http://localhost:${PORT}`);
  console.log(`Health: http://localhost:${PORT}/api/health`);
  console.log(`Rooms: http://localhost:${PORT}/api/rooms`);
  console.log(`Frontend: ${CLIENT_URL}`);
  console.log("------------------------------------");
});

// Graceful shutdown
function shutdown() {
  clearInterval(cleanupInterval);

  io.close(() => {
    httpServer.close(() => {
      process.exit(0);
    });
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
