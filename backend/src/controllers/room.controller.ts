import type { Request, Response } from "express";
import { roomService } from "../services/room.service.js";

export const createRoom = (_req: Request, res: Response) => {
  try {
    const room = roomService.createRoom();

    res.status(201).json({
      success: true,
      message: "Transfer room created successfully",
      data: room,
    });
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === "SERVER_CAPACITY_REACHED"
    ) {
      res.status(503).json({
        success: false,
        message: "Server is currently at capacity",
      });
      return;
    }

    console.error("Room creation failed:", error);

    res.status(500).json({
      success: false,
      message: "Unable to create transfer room",
    });
  }
};
