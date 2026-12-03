# ShareFlow

### Secure Peer-to-Peer File Sharing Web Application

> Share files directly between devices using WebRTC. Fast, simple, browser-based file sharing without uploading files to cloud storage or requiring user accounts.

---

# 🚀 Live Demo

> 🌐 **Live Application:** [https://shareflow-frontend-xw8v.onrender.com/](https://shareflow-frontend-xw8v.onrender.com/)

> ⚙️ **Backend API:** [https://shareflow-si5a.onrender.com](https://shareflow-si5a.onrender.com)

> **Note:** The application is hosted on Render's free tier. The backend may take some time to wake up after periods of inactivity.

---

# 📸 Application Preview

### Home Page

![ShareFlow Home Page](docs/screenshots/home.png)

### Send Files

![Send Files](docs/screenshots/send-files.png)

### Receive Files

![Receive Files](docs/screenshots/receive-files.png)

### File Transfer Progress

| Sender Side | Receiver Side |
|-------------|---------------|
| ![Sender Progress](docs/screenshots/sender-progress.png) | ![Receiver Progress](docs/screenshots/receiver-progress.png) |


---

# ✨ Features

## 📤 File Sharing

- Peer-to-peer file transfer using WebRTC DataChannel.
- Share files between different devices.
- Room-based file sharing using an 8-character sharing code.
- No user registration or login required.
- No cloud file storage required for the direct-transfer workflow.
- Support for large file transfers using chunk-based transmission.

## 🔗 Room Management

- Generate unique 8-character sharing codes.
- Secure sender authorization using a host token.
- Join sharing rooms using the provided code.
- Automatic room expiration after 10 minutes.
- Support for one sender and one receiver per room.
- Reuse the same room after cancelling a transfer.

## 📊 Transfer Progress

- Real-time transfer progress tracking.
- File transfer percentage and transferred size.
- Transfer speed calculation.
- Estimated remaining time (ETA).
- Separate progress indicators for sender and receiver.

## ❌ Transfer Cancellation

- Cancel file transfer from the sender side.
- Cancel file receiving from the receiver side.
- Notify the other participant when a transfer is cancelled.
- Discard incomplete files after cancellation.
- Continue using the same sharing room after cancellation.

## ⚡ WebRTC Communication

- Direct peer-to-peer communication between browsers.
- Socket.IO-based signaling.
- ICE candidate exchange.
- STUN server configuration.
- WebRTC DataChannel for transferring binary file data.
- Buffered amount monitoring and backpressure handling.

## 🎨 User Interface

- Modern dark-themed interface.
- Responsive design.
- Animated UI elements.
- Drag-and-drop file selection.
- Selected file list with file size.
- Download received files directly from the browser.

---

## 🏗️ Architecture

ShareFlow uses a **server-assisted peer-to-peer architecture**. The backend manages rooms and WebRTC signaling, while files are transferred directly between connected browsers using WebRTC DataChannels.

### System Architecture

```mermaid
flowchart TB
    subgraph Clients["Client Browsers"]
        A["Sender Browser"]
        B["Receiver Browser"]
    end

    subgraph Backend["ShareFlow Backend - Render"]
        API["Express REST API"]
        SOCKET["Socket.IO Server"]
        ROOM["Room Management"]
    end

    STUN["Google STUN Server"]

    A -->|"Create Room / HTTP"| API
    API --> ROOM

    B -->|"Join Room / HTTP"| API
    API --> ROOM

    A <-->|"Signaling: Offer, Answer, ICE Candidates"| SOCKET
    B <-->|"Signaling: Offer, Answer, ICE Candidates"| SOCKET

    SOCKET <--> ROOM

    A <-->|"ICE Connectivity Discovery"| STUN
    B <-->|"ICE Connectivity Discovery"| STUN

    A <-->|"WebRTC DataChannel: File Chunks"| B
```

### How It Works

1. **Room Creation:** The sender creates a room through the backend and receives a unique room code.
2. **Room Joining:** The receiver joins using the room code.
3. **Signaling:** Socket.IO exchanges WebRTC offers, answers, and ICE candidates between the browsers.
4. **Connection Establishment:** WebRTC uses ICE and STUN to discover a possible direct connection between the browsers.
5. **File Transfer:** Once connected, files are transferred directly through the WebRTC DataChannel in chunks.
6. **Transfer Progress:** Both browsers track transfer progress, speed, and completion status.

**Important:** Socket.IO handles signaling, not the actual file transfer. In the direct peer-to-peer transfer workflow, file contents are not routed through the ShareFlow backend.


# 🛠 Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React.js |
| Language | TypeScript |
| Build Tool | Vite |
| Styling | CSS |
| Animations | Motion for React |
| Icons | Lucide React |
| Backend | Node.js |
| Backend Framework | Express.js |
| Real-Time Communication | Socket.IO |
| File Transfer | WebRTC DataChannel |
| Networking | ICE, STUN |
| Version Control | Git & GitHub |
| Frontend Deployment | Render Static Site |
| Backend Deployment | Render Web Service |

---

# 🏗️ Architecture

ShareFlow uses a **server-assisted peer-to-peer architecture**.

The backend is responsible for room creation, participant management and WebRTC signaling. Once the peer-to-peer connection is established, actual file data travels directly between the sender and receiver through the WebRTC DataChannel.

```mermaid
flowchart TD
    A[Sender Browser] --> B[ShareFlow Frontend]
    C[Receiver Browser] --> D[ShareFlow Frontend]

    B --> E[Node.js Backend]
    D --> E

    E --> F[Express API]
    E --> G[Socket.IO Signaling]

    G --> H[WebRTC Offer / Answer]
    G --> I[ICE Candidate Exchange]

    H --> J[Peer Connection]
    I --> J

    J --> K[WebRTC DataChannel]

    K <-->|Direct File Transfer| L[Sender and Receiver]

    M[STUN Server] -.-> J
```

---

### How File Transfer Works

1. **Room Creation:** Sender requests a new sharing room from the backend.
2. **Room Joining:** Receiver enters the 8-character sharing code.
3. **Signaling:** Socket.IO exchanges WebRTC offers, answers and ICE candidates.
4. **Peer Connection:** WebRTC establishes a direct connection between both browsers.
5. **File Transfer:** Files are divided into smaller chunks and transmitted through the WebRTC DataChannel.
6. **File Reconstruction:** Receiver collects the chunks and reconstructs the original file.
7. **Download:** Receiver downloads the completed file.

**Important:** The backend facilitates connection establishment but does not handle or store the actual file data in the direct-transfer workflow. A TURN server may be required when a direct connection cannot be established.

---

# 📁 Project Structure

```text
ShareFlow/
│
├── backend/
│   ├── src/
│   │   ├── controllers/
│   │   │   └── room.controller.ts
│   │   │
│   │   ├── routes/
│   │   │   └── room.routes.ts
│   │   │
│   │   ├── services/
│   │   │   └── room.service.ts
│   │   │
│   │   ├── signaling/
│   │   │   └── room.signaling.ts
│   │   │
│   │   └── server.ts
│   │
│   ├── .env.example
│   ├── package.json
│   └── tsconfig.json
│
├── frontend/
│   ├── public/
│   │
│   ├── src/
│   │   ├── assets/
│   │   ├── services/
│   │   │   ├── api.ts
│   │   │   └── socket.ts
│   │   │
│   │   ├── webrtc/
│   │   │   ├── fileReceiver.ts
│   │   │   ├── fileTransfer.ts
│   │   │   ├── peerConnection.ts
│   │   │   └── webrtcManager.ts
│   │   │
│   │   ├── App.tsx
│   │   ├── App.css
│   │   ├── index.css
│   │   └── main.tsx
│   │
│   ├── .env.example
│   ├── package.json
│   └── vite.config.ts
│
├── .gitignore
├── .nvmrc
└── README.md
```

---

# ⚙️ Installation

## Prerequisites

- Node.js 24+
- npm
- Git
- VS Code (recommended)

## Clone Repository

```bash
git clone https://github.com/tirthrmodi4710/ShareFlow.git

cd ShareFlow
```

## Frontend Setup

Navigate to the frontend directory:

```bash
cd frontend
```

Install dependencies:

```bash
npm install
```

Configure environment variables:

Create a `.env` file:

```env
VITE_API_URL=http://localhost:3001
```

Start the development server:

```bash
npm run dev
```

Frontend will run at:

```text
http://localhost:5173
```

## Backend Setup

Open another terminal and navigate to the backend directory:

```bash
cd backend
```

Install dependencies:

```bash
npm install
```

Configure environment variables:

Create a `.env` file:

```env
PORT=3001
CLIENT_URL=http://localhost:5173
```

Start the backend development server:

```bash
npm run dev
```

Backend will run at:

```text
http://localhost:3001
```

---

# 🔑 Environment Variables

### Frontend

| Variable | Description |
|---|---|
| `VITE_API_URL` | Backend API and Socket.IO server URL |

### Backend

| Variable | Description |
|---|---|
| `PORT` | Backend server port |
| `CLIENT_URL` | Allowed frontend origin for CORS |

**Note:** Actual environment files are excluded from Git using `.gitignore`. Create local `.env` files using the provided `.env.example` files.

---

# 📦 Dependencies

### Frontend

- React
- TypeScript
- Vite
- Socket.IO Client
- Motion for React
- Lucide React
- React Router DOM

### Backend

- Express
- Socket.IO
- CORS
- Dotenv
- TypeScript
- TSX

### Browser Technologies

- WebRTC
- WebRTC DataChannel
- Web Speech and browser APIs where applicable

---

# 🧠 Application Workflow

```text
Sender Opens ShareFlow
          ↓
Select Files
          ↓
Create Sharing Room
          ↓
Generate Sharing Code
          ↓
Receiver Enters Sharing Code
          ↓
Join Sharing Room
          ↓
WebRTC Signaling
          ↓
Peer-to-Peer Connection
          ↓
WebRTC DataChannel Established
          ↓
File Divided into 64 KB Chunks
          ↓
Direct File Transfer
          ↓
Live Progress Tracking
          ↓
File Reconstruction
          ↓
Download Received File
```

---

# 🔒 Security

- Sender authorization using a randomly generated host token.
- Unique room codes for transfer sessions.
- Automatic room expiration.
- CORS configuration to restrict frontend origins.
- WebRTC DataChannel for direct peer-to-peer communication.
- No application-side cloud storage of transferred files in the direct-transfer workflow.
- Environment variables used for deployment configuration.
- Sensitive environment files excluded from Git.

**Network note:** WebRTC provides encrypted transport, but direct connectivity is not guaranteed on every network. A TURN relay may be required in restrictive network environments.

---

# 🚀 Deployment

ShareFlow is deployed using Render's free hosting services.

| Component | Platform | Service Type |
|---|---|---|
| Frontend | Render | Static Site |
| Backend | Render | Web Service |

### Deployment Architecture

```text
GitHub Repository
        |
        |
        ├── Frontend
        |      |
        |      └── Render Static Site
        |
        └── Backend
               |
               └── Render Web Service
```

### Live URLs

- Frontend: https://shareflow-frontend-xw8v.onrender.com/
- Backend: https://shareflow-si5a.onrender.com

### Deployment Notes

- Both services are connected to the GitHub repository.
- Production deployments use the `main` branch.
- The `development` branch is used for ongoing development.
- Render environment variables configure communication between frontend and backend.
- Render's free backend service may spin down after inactivity.

---

## ⚠️ Current Limitations

- **No TURN Server:** ShareFlow currently uses a STUN server without TURN relay support. Direct connections may fail on restrictive NATs or firewalls.
- **In-Memory Room Storage:** Room information is stored in backend memory and may be lost when the server restarts.
- **Free-Tier Hosting:** The backend is hosted on Render's free tier and may take time to wake up after inactivity.
- **Memory Usage:** The receiver currently buffers incoming file chunks in memory before creating the downloadable file. Very large files may require significant browser memory.
- **Network Dependency:** Successful transfers depend on browser compatibility, network conditions, and WebRTC connectivity.

---

# 🔮 Future Enhancements

- QR code generation for sharing rooms.
- TURN server integration for improved network connectivity.
- Multiple file transfer queue.
- Transfer history.
- Improved mobile experience.
- Better memory management for very large files.
- Transfer reliability and recovery improvements.
- Enhanced room security and rate limiting.
- Docker containerization.
- Jenkins CI/CD pipeline.
- Prometheus and Grafana monitoring.

---

# 👨‍💻 Author

**Tirth Modi**

- GitHub: [tirthrmodi4710](https://github.com/tirthrmodi4710)
- Project Repository: [ShareFlow](https://github.com/tirthrmodi4710/ShareFlow)

---

## 📄 License

Copyright © 2026 Tirth R. Modi. All Rights Reserved.

This project is available for viewing, downloading, copying, and personal or internal use only.

Modification, redistribution, sublicensing, resale, or commercial redistribution without prior written permission is strictly prohibited.

See the [LICENSE](LICENSE) file for complete terms.

---

⭐ If you find this project useful, consider giving it a star on GitHub!

---

> Built with ❤️ using React, TypeScript, Node.js and WebRTC.