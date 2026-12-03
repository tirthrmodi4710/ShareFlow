const API_URL =
  import.meta.env.VITE_API_URL || "http://localhost:3001";

export interface CreateRoomResponse {
  success: boolean;
  message: string;
  data?: {
    code: string;
    hostToken: string;
    expiresAt: number;
  };
}

export async function createTransferRoom(): Promise<CreateRoomResponse> {
  const response = await fetch(`${API_URL}/api/rooms`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
  });

  const result: CreateRoomResponse = await response.json();

  if (!response.ok || !result.success || !result.data) {
    throw new Error(result.message || "Unable to create transfer room");
  }

  return result;
}

export { API_URL };
