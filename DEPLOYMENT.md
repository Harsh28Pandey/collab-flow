# Collab Flow – Production Deployment Guide

Architecture:
- **Frontend:** Netlify (`frontend/`)
- **Backend + Socket.IO:** Render (`backend/`)
- **Database:** MongoDB Atlas
- **Video Conferencing:** LiveKit SFU (LiveKit Cloud or dedicated VPS)

---

## 1. MongoDB Atlas Setup
1. Create or use your existing MongoDB Atlas cluster.
2. Under **Network Access**, allow Render's outbound IPs (or `0.0.0.0/0` if using dynamic Render IPs) with strong database user credentials.
3. Copy the SRV connection string (`mongodb+srv://<user>:<password>@<cluster>.mongodb.net/collabflow`) into Render's `MONGO_URI`.

---

## 2. Backend Deployment on Render
`render.yaml` at the repository root configures the Render Web Service:
- **Root Directory:** `backend`
- **Build Command:** `npm install`
- **Start Command:** `npm start` (`node server.js`, bound to `0.0.0.0:$PORT`)
- **Health Check Path:** `/health/ready` (also exposes `/health` and `/api/health`)

### Required Render Environment Variables
| Variable | Description |
|---|---|
| `NODE_ENV` | `production` |
| `PORT` | `10000` (Render sets `PORT` automatically) |
| `MONGO_URI` | MongoDB Atlas SRV connection string |
| `JWT_SECRET` | Strong random secret (at least 32 chars) |
| `CLIENT_URL` | `https://collaspace.netlify.app` (exact Netlify URL, no trailing slash) |
| `MAIL_USER` | SMTP / Gmail sender address |
| `MAIL_PASS` | SMTP / Gmail App Password |
| `IMAGEKIT_PUBLIC_KEY` | ImageKit public key |
| `IMAGEKIT_PRIVATE_KEY` | ImageKit private key |
| `IMAGEKIT_URL_ENDPOINT` | ImageKit endpoint URL |
| `LIVEKIT_URL` | Production `wss://...` LiveKit URL |
| `LIVEKIT_API_KEY` | LiveKit API key |
| `LIVEKIT_API_SECRET` | LiveKit API secret |

> **Render Free Tier Note:** Render's free Web Service tier spins down after 15 minutes of inactivity, causing a 30–60s cold start on the first request. Upgrading to a paid Render instance keeps the server and Socket.IO connections warm continuously.

---

## 3. LiveKit Production Infrastructure
Deploying the Render backend does **not** deploy a LiveKit media server. Use either:
- **Option A — LiveKit Cloud** (recommended): Create a project at cloud.livekit.io, copy the `wss://<project>.livekit.cloud` URL, API key, and API secret into Render (`LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`) and `VITE_LIVEKIT_URL` on Netlify.
- **Option B — Self-Hosted LiveKit VPS**:
  - Provision a Linux VPS with Docker and a domain (e.g. `livekit.yourdomain.com`) behind TLS/SSL (Caddy or Nginx) for `wss://`.
  - Open firewall ports: `80/tcp`, `443/tcp`, `7881/tcp` (RTC over TCP), `7882/udp` or `50000-60000/udp` (WebRTC media), and enable TURN/TLS on `443/tcp` or `3478/udp` for restrictive corporate networks.

---

## 4. Frontend Deployment on Netlify
`netlify.toml` at the repository root and `frontend/public/_redirects` configure:
- **Base Directory:** `frontend`
- **Build Command:** `npm run build`
- **Publish Directory:** `dist`
- **SPA Fallback:** `/* -> /index.html 200` (prevents 404 on direct route refresh such as `/admin/dashboard`, `/user/messaging`, `/meeting/:meetingId`)

### Required Netlify Environment Variables
| Variable | Value |
|---|---|
| `VITE_BASE_URL` | Your Render backend URL (`https://<your-render-service>.onrender.com`) |
| `VITE_SOCKET_URL` | Your Render backend URL (`https://<your-render-service>.onrender.com`) |
| `VITE_LIVEKIT_URL` | Production LiveKit WebSocket URL (`wss://...`) |

> **Important:** After updating any `VITE_*` variable in Netlify, trigger **Clear cache and deploy site** so Vite bakes the new URLs into the production bundle.

---

## 5. Post-Deploy Verification Checklist
1. `GET https://<render-url>/health` returns `200 { status: "ok" }`.
2. `GET https://<render-url>/health/ready` returns `200 { status: "ready", database: "connected", socket: "ready" }`.
3. Register / Login from Netlify, verify email OTP, and refresh protected routes (`/admin/dashboard`, `/user/messaging`, `/meeting/:id`).
4. Confirm Socket.IO connects via `wss://` with zero CORS errors in browser DevTools.
5. Join a meeting from two devices/networks and verify LiveKit audio/video and screen sharing.
