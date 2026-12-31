const { AccessToken, RoomServiceClient } = require("livekit-server-sdk");

function getLiveKitEnv() {
    const url = process.env.LIVEKIT_URL || "ws://localhost:7880";
    const apiKey = process.env.LIVEKIT_API_KEY;
    const apiSecret = process.env.LIVEKIT_API_SECRET;
    return { url, apiKey, apiSecret };
}

function getRoomServiceClient() {
    const { url, apiKey, apiSecret } = getLiveKitEnv();
    if (!apiKey || !apiSecret) return null;
    // RoomServiceClient uses HTTP/HTTPS endpoint derived from ws/wss URL
    const httpUrl = url.replace(/^ws:\/\//i, "http://").replace(/^wss:\/\//i, "https://");
    return new RoomServiceClient(httpUrl, apiKey, apiSecret);
}

/**
 * Generates a short-lived LiveKit access token on the backend.
 * Never exposes LIVEKIT_API_SECRET to the client.
 */
async function generateLiveKitToken({ user, meeting, isHost = false }) {
    const { url, apiKey, apiSecret } = getLiveKitEnv();
    if (!apiKey || !apiSecret) {
        throw new Error("LiveKit credentials (LIVEKIT_API_KEY / LIVEKIT_API_SECRET) are not configured on the server");
    }

    const at = new AccessToken(apiKey, apiSecret, {
        identity: String(user._id),
        name: user.name,
        ttl: "2h",
        metadata: JSON.stringify({
            userId: String(user._id),
            role: user.role,
            isHost: !!isHost,
            profileImageUrl: user.profileImageUrl || null,
        }),
    });

    at.addGrant({
        roomJoin: true,
        room: meeting.meetingRoomId,
        canPublish: true,
        canSubscribe: true,
        canPublishData: true,
        roomAdmin: !!isHost,
    });

    const token = await at.toJwt();
    return {
        token,
        livekitUrl: url,
        roomName: meeting.meetingRoomId,
    };
}

async function ensureLiveKitRoom(roomName) {
    const client = getRoomServiceClient();
    if (!client) return;
    try {
        await client.createRoom({
            name: roomName,
            emptyTimeout: 300,
            maxParticipants: 100,
        });
    } catch {
        // Room may already exist or LiveKit server may auto-create on join
    }
}

async function muteLiveKitParticipant(roomName, identity, mute = true) {
    const client = getRoomServiceClient();
    if (!client) return;
    try {
        const participant = await client.getParticipant(roomName, String(identity));
        for (const track of participant.tracks || []) {
            // TrackType.AUDIO === 0
            if (track.type === 0 && track.sid) {
                await client.mutePublishedTrack(roomName, String(identity), track.sid, mute);
            }
        }
    } catch (err) {
        console.warn("LiveKit mute warning:", err.message);
    }
}

async function removeLiveKitParticipant(roomName, identity) {
    const client = getRoomServiceClient();
    if (!client) return;
    try {
        await client.removeParticipant(roomName, String(identity));
    } catch (err) {
        console.warn("LiveKit removeParticipant warning:", err.message);
    }
}

async function closeLiveKitRoom(roomName) {
    const client = getRoomServiceClient();
    if (!client) return;
    try {
        await client.deleteRoom(roomName);
    } catch (err) {
        console.warn("LiveKit deleteRoom warning:", err.message);
    }
}

module.exports = {
    getLiveKitEnv,
    generateLiveKitToken,
    ensureLiveKitRoom,
    muteLiveKitParticipant,
    removeLiveKitParticipant,
    closeLiveKitRoom,
};
