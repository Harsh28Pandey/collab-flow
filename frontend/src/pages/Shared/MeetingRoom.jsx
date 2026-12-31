import React, { useContext, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
    LiveKitRoom,
    RoomAudioRenderer,
    VideoTrack,
    useConnectionState,
    useLocalParticipant,
    useParticipants,
    useTracks,
} from "@livekit/components-react";
import "@livekit/components-styles";
import { ConnectionState, Track } from "livekit-client";
import {
    Video, VideoOff, Mic, MicOff, MonitorUp, Hand, Smile, MessageSquare, Users,
    Settings, PhoneOff, Power, Lock, Unlock, Pin, PinOff, Copy, Check, Send,
    ShieldAlert, Clock, RefreshCw, Loader2, ArrowLeft, Search, VolumeX, UserX, Maximize2
} from "lucide-react";
import moment from "moment";
import toast from "react-hot-toast";
import axiosInstance from "../../utils/axiosInstance.js";
import { API_PATHS } from "../../utils/apiPaths.js";
import { UserContext } from "../../context/userContext.jsx";
import { useSocket } from "../../context/SocketContext.jsx";

const REACTIONS = ["👍", "❤️", "🎉", "👏", "🔥"];

const MeetingRoom = () => {
    const { meetingId } = useParams();
    const { user } = useContext(UserContext);
    const { socket } = useSocket() || {};
    const navigate = useNavigate();

    // Stage: lobby | connecting | connected | blocked | ended | error
    const [stage, setStage] = useState("lobby");
    const [meeting, setMeeting] = useState(null);
    const [loadingMeta, setLoadingMeta] = useState(true);
    const [errorMessage, setErrorMessage] = useState("");
    const [scheduledStart, setScheduledStart] = useState(null);

    // Pre-meeting lobby device state
    const [camEnabled, setCamEnabled] = useState(true);
    const [micEnabled, setMicEnabled] = useState(true);
    const [devices, setDevices] = useState({ cameras: [], mics: [], speakers: [] });
    const [selectedCam, setSelectedCam] = useState("");
    const [selectedMic, setSelectedMic] = useState("");
    const [selectedSpeaker, setSelectedSpeaker] = useState("");
    const [deviceError, setDeviceError] = useState("");
    const [micLevel, setMicLevel] = useState(0);
    const previewVideoRef = useRef(null);
    const previewStreamRef = useRef(null);
    const audioCtxRef = useRef(null);

    // LiveKit session state
    const [lkToken, setLkToken] = useState("");
    const [lkUrl, setLkUrl] = useState(import.meta.env.VITE_LIVEKIT_URL || "ws://localhost:7880");
    const [isHost, setIsHost] = useState(false);

    const baseMeetingsPath = user?.role === "admin" ? "/admin/team-meetings" : "/user/team-meetings";

    // Load meeting metadata first
    useEffect(() => {
        const loadMeta = async () => {
            try {
                setLoadingMeta(true);
                const res = await axiosInstance.get(API_PATHS.MEETINGS.GET(meetingId));
                const m = res.data?.meeting;
                setMeeting(m);
                if (m?.status === "cancelled") {
                    setErrorMessage("This meeting has been cancelled.");
                    setStage("error");
                } else if (m?.status === "completed") {
                    setErrorMessage("This meeting has already ended.");
                    setStage("error");
                }
            } catch (err) {
                setErrorMessage(err.response?.data?.message || "Unable to access this meeting");
                setStage("error");
            } finally {
                setLoadingMeta(false);
            }
        };
        loadMeta();
    }, [meetingId]);

    // Initialize pre-meeting camera & microphone preview
    const stopPreviewStream = () => {
        if (previewStreamRef.current) {
            previewStreamRef.current.getTracks().forEach((t) => t.stop());
            previewStreamRef.current = null;
        }
        if (audioCtxRef.current) {
            audioCtxRef.current.close().catch(() => {});
            audioCtxRef.current = null;
        }
    };

    useEffect(() => {
        if (stage !== "lobby") return;
        let active = true;

        const initPreview = async () => {
            try {
                setDeviceError("");
                if (!navigator.mediaDevices?.getUserMedia) {
                    setDeviceError("Your browser does not support media device capture.");
                    return;
                }
                const stream = await navigator.mediaDevices.getUserMedia({
                    video: selectedCam ? { deviceId: { exact: selectedCam } } : true,
                    audio: selectedMic ? { deviceId: { exact: selectedMic } } : true,
                });
                if (!active) {
                    stream.getTracks().forEach((t) => t.stop());
                    return;
                }
                stopPreviewStream();
                previewStreamRef.current = stream;

                if (previewVideoRef.current) {
                    previewVideoRef.current.srcObject = stream;
                }

                // Sync initial track enabled states
                stream.getVideoTracks().forEach((t) => (t.enabled = camEnabled));
                stream.getAudioTracks().forEach((t) => (t.enabled = micEnabled));

                // Enumerate devices after permission granted
                const all = await navigator.mediaDevices.enumerateDevices();
                setDevices({
                    cameras: all.filter((d) => d.kind === "videoinput"),
                    mics: all.filter((d) => d.kind === "audioinput"),
                    speakers: all.filter((d) => d.kind === "audiooutput"),
                });

                // Live microphone level meter
                const AudioCtx = window.AudioContext || window.webkitAudioContext;
                if (AudioCtx && stream.getAudioTracks().length > 0) {
                    const ctx = new AudioCtx();
                    audioCtxRef.current = ctx;
                    const src = ctx.createMediaStreamSource(stream);
                    const analyser = ctx.createAnalyser();
                    analyser.fftSize = 256;
                    src.connect(analyser);
                    const data = new Uint8Array(analyser.frequencyBinCount);
                    const tick = () => {
                        if (!active || !audioCtxRef.current) return;
                        analyser.getByteFrequencyData(data);
                        const avg = data.reduce((a, b) => a + b, 0) / data.length;
                        setMicLevel(Math.min(100, Math.round((avg / 128) * 100)));
                        requestAnimationFrame(tick);
                    };
                    tick();
                }
            } catch (err) {
                if (err.name === "NotAllowedError" || err.name === "PermissionDeniedError") {
                    setDeviceError("Camera or microphone permission was denied. Allow access in your browser settings or join muted.");
                } else if (err.name === "NotFoundError") {
                    setDeviceError("No camera or microphone detected on this device.");
                } else {
                    setDeviceError(err.message || "Could not access media devices.");
                }
            }
        };

        initPreview();
        return () => {
            active = false;
            stopPreviewStream();
        };
    }, [stage, selectedCam, selectedMic]);

    useEffect(() => {
        if (previewStreamRef.current) {
            previewStreamRef.current.getVideoTracks().forEach((t) => (t.enabled = camEnabled));
        }
    }, [camEnabled]);

    useEffect(() => {
        if (previewStreamRef.current) {
            previewStreamRef.current.getAudioTracks().forEach((t) => (t.enabled = micEnabled));
        }
    }, [micEnabled]);

    const handleJoinMeeting = async () => {
        try {
            setStage("connecting");
            setErrorMessage("");
            stopPreviewStream();

            const res = await axiosInstance.post(API_PATHS.MEETINGS.JOIN(meetingId));
            const data = res.data;
            setLkToken(data.token);
            setLkUrl(data.livekitUrl || import.meta.env.VITE_LIVEKIT_URL || "ws://localhost:7880");
            setIsHost(!!data.isHost);
            if (data.meeting) setMeeting(data.meeting);
            setStage("connected");
        } catch (err) {
            const code = err.response?.data?.code;
            const msg = err.response?.data?.message || "Unable to join meeting";
            setErrorMessage(msg);
            if (code === "OUTSIDE_JOIN_WINDOW") {
                setScheduledStart(err.response?.data?.startTime || null);
                setStage("blocked");
            } else {
                setStage("error");
            }
        }
    };

    return (
        <div className="w-screen h-screen bg-[#050505] text-zinc-100 flex flex-col overflow-hidden">
            {stage === "lobby" && (
                <PreMeetingLobby
                    meeting={meeting}
                    loadingMeta={loadingMeta}
                    previewVideoRef={previewVideoRef}
                    camEnabled={camEnabled}
                    setCamEnabled={setCamEnabled}
                    micEnabled={micEnabled}
                    setMicEnabled={setMicEnabled}
                    micLevel={micLevel}
                    devices={devices}
                    selectedCam={selectedCam}
                    setSelectedCam={setSelectedCam}
                    selectedMic={selectedMic}
                    setSelectedMic={setSelectedMic}
                    selectedSpeaker={selectedSpeaker}
                    setSelectedSpeaker={setSelectedSpeaker}
                    deviceError={deviceError}
                    onJoin={handleJoinMeeting}
                    onBack={() => navigate(baseMeetingsPath)}
                />
            )}

            {stage === "connecting" && (
                <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-3">
                    <Loader2 className="w-9 h-9 text-cyan-400 animate-spin" />
                    <p className="text-sm font-semibold text-white">Connecting to LiveKit SFU room...</p>
                    <p className="text-xs text-zinc-500">Authenticating participant & negotiating media tracks</p>
                </div>
            )}

            {stage === "blocked" && (
                <div className="flex-1 flex items-center justify-center p-4">
                    <div className="max-w-md w-full bg-zinc-950 border border-white/10 rounded-3xl p-8 text-center space-y-4">
                        <Clock className="w-10 h-10 text-amber-400 mx-auto" />
                        <h2 className="text-lg font-bold text-white">Meeting Room Not Open Yet</h2>
                        <p className="text-xs text-zinc-400">{errorMessage}</p>
                        {scheduledStart && (
                            <p className="text-xs font-mono text-cyan-300">
                                Starts: {moment(scheduledStart).format("MMM D, YYYY • HH:mm")}
                            </p>
                        )}
                        <div className="flex justify-center gap-2">
                            <button onClick={handleJoinMeeting} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-cyan-500 text-zinc-950 text-xs font-semibold cursor-pointer">
                                <RefreshCw className="w-3.5 h-3.5" /> Check Again
                            </button>
                            <button onClick={() => navigate(baseMeetingsPath)} className="px-4 py-2 rounded-xl bg-zinc-900 text-xs text-zinc-300 cursor-pointer">
                                Back
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {stage === "error" && (
                <div className="flex-1 flex items-center justify-center p-4">
                    <div className="max-w-md w-full bg-zinc-950 border border-red-500/20 rounded-3xl p-8 text-center space-y-4">
                        <ShieldAlert className="w-10 h-10 text-red-400 mx-auto" />
                        <h2 className="text-lg font-bold text-white">Unable to Join Meeting</h2>
                        <p className="text-xs text-zinc-400">{errorMessage}</p>
                        <div className="flex justify-center gap-2">
                            <button onClick={() => setStage("lobby")} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-cyan-500 text-zinc-950 text-xs font-semibold cursor-pointer">
                                <RefreshCw className="w-3.5 h-3.5" /> Retry
                            </button>
                            <button onClick={() => navigate(baseMeetingsPath)} className="px-4 py-2 rounded-xl bg-zinc-900 text-xs text-zinc-300 cursor-pointer">
                                Back to Meetings
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {stage === "ended" && (
                <div className="flex-1 flex items-center justify-center p-4">
                    <div className="max-w-md w-full bg-zinc-950 border border-white/10 rounded-3xl p-8 text-center space-y-4">
                        <Video className="w-10 h-10 text-cyan-400 mx-auto" />
                        <h2 className="text-lg font-bold text-white">You Left the Meeting</h2>
                        <p className="text-xs text-zinc-400">Your attendance has been recorded.</p>
                        <div className="flex justify-center gap-2">
                            <button onClick={() => setStage("lobby")} className="px-4 py-2 rounded-xl bg-cyan-500/20 border border-cyan-500/30 text-cyan-300 text-xs font-semibold cursor-pointer">
                                Rejoin Lobby
                            </button>
                            <button onClick={() => navigate(baseMeetingsPath)} className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-xs font-semibold cursor-pointer">
                                Return to Dashboard
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {stage === "connected" && lkToken && (
                <LiveKitRoom
                    token={lkToken}
                    serverUrl={lkUrl}
                    connect={true}
                    video={camEnabled}
                    audio={micEnabled}
                    options={{
                        adaptiveStream: true,
                        dynacast: true,
                        videoCaptureDefaults: selectedCam ? { deviceId: selectedCam } : undefined,
                        audioCaptureDefaults: selectedMic ? { deviceId: selectedMic } : undefined,
                    }}
                    onConnected={() => {
                        axiosInstance.post(API_PATHS.MEETINGS.ATTENDANCE(meetingId), { event: "joined" }).catch(() => {});
                    }}
                    onDisconnected={() => {
                        axiosInstance.post(API_PATHS.MEETINGS.ATTENDANCE(meetingId), { event: "left" }).catch(() => {});
                        setStage("ended");
                    }}
                    onError={(err) => {
                        toast.error(err?.message || "LiveKit connection error");
                    }}
                    className="flex-1 flex flex-col overflow-hidden"
                >
                    <RoomAudioRenderer />
                    <ConferenceWorkspace
                        meetingId={meetingId}
                        meeting={meeting}
                        setMeeting={setMeeting}
                        isHost={isHost}
                        user={user}
                        socket={socket}
                        devices={devices}
                        onLeave={() => setStage("ended")}
                    />
                </LiveKitRoom>
            )}
        </div>
    );
};

// ==================== PRE-MEETING LOBBY ====================
const PreMeetingLobby = ({
    meeting, loadingMeta, previewVideoRef, camEnabled, setCamEnabled, micEnabled, setMicEnabled,
    micLevel, devices, selectedCam, setSelectedCam, selectedMic, setSelectedMic,
    selectedSpeaker, setSelectedSpeaker, deviceError, onJoin, onBack,
}) => (
    <div className="flex-1 flex flex-col overflow-y-auto">
        <header className="h-16 px-6 border-b border-white/10 bg-zinc-950/90 flex items-center justify-between flex-shrink-0">
            <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-cyan-500 to-blue-600 flex items-center justify-center text-white">
                    <Video className="w-4 h-4" />
                </div>
                <span className="text-base font-black text-white">
                    Collab <span className="text-cyan-400">Flow</span>
                </span>
            </div>
            <button onClick={onBack} className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-zinc-900 border border-white/10 text-xs text-zinc-300 hover:text-white cursor-pointer">
                <ArrowLeft className="w-3.5 h-3.5" /> Back to Meetings
            </button>
        </header>

        <div className="flex-1 flex items-center justify-center p-4 sm:p-8">
            <div className="max-w-5xl w-full grid grid-cols-1 lg:grid-cols-5 gap-6 items-center">
                {/* Camera Preview */}
                <div className="lg:col-span-3 bg-zinc-950 border border-white/10 rounded-3xl p-4 space-y-4">
                    <div className="relative aspect-video bg-zinc-900 rounded-2xl overflow-hidden flex items-center justify-center">
                        <video
                            ref={previewVideoRef}
                            autoPlay
                            muted
                            playsInline
                            className={`w-full h-full object-cover scale-x-[-1] ${camEnabled ? "block" : "hidden"}`}
                        />
                        {!camEnabled && (
                            <div className="text-center space-y-2">
                                <VideoOff className="w-10 h-10 text-zinc-500 mx-auto" />
                                <p className="text-xs text-zinc-400">Camera is off</p>
                            </div>
                        )}
                        <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-3 bg-zinc-950/80 backdrop-blur-md px-4 py-2 rounded-2xl border border-white/10">
                            <button
                                type="button"
                                onClick={() => setMicEnabled((v) => !v)}
                                className={`p-2.5 rounded-xl cursor-pointer ${micEnabled ? "bg-zinc-800 text-white" : "bg-red-500/20 text-red-300 border border-red-500/30"}`}
                                title={micEnabled ? "Mute microphone" : "Unmute microphone"}
                            >
                                {micEnabled ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                            </button>
                            <button
                                type="button"
                                onClick={() => setCamEnabled((v) => !v)}
                                className={`p-2.5 rounded-xl cursor-pointer ${camEnabled ? "bg-zinc-800 text-white" : "bg-red-500/20 text-red-300 border border-red-500/30"}`}
                                title={camEnabled ? "Turn off camera" : "Turn on camera"}
                            >
                                {camEnabled ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
                            </button>
                        </div>
                    </div>

                    {/* Mic level indicator */}
                    <div className="flex items-center gap-3 px-2">
                        <Mic className="w-3.5 h-3.5 text-cyan-400 flex-shrink-0" />
                        <div className="flex-1 h-1.5 bg-zinc-900 rounded-full overflow-hidden">
                            <div className="h-full bg-gradient-to-r from-cyan-400 to-emerald-400 transition-all duration-100" style={{ width: `${micEnabled ? micLevel : 0}%` }} />
                        </div>
                        <span className="text-[11px] font-mono text-zinc-400">{micEnabled ? "Mic active" : "Muted"}</span>
                    </div>

                    {deviceError && (
                        <div className="px-3.5 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200">
                            {deviceError}
                        </div>
                    )}

                    {/* Device Selectors */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <select value={selectedCam} onChange={(e) => setSelectedCam(e.target.value)} className="px-3 py-2 rounded-xl bg-zinc-900 border border-white/10 text-xs text-zinc-200 outline-none">
                            <option value="">Default Camera</option>
                            {devices.cameras.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || "Camera"}</option>)}
                        </select>
                        <select value={selectedMic} onChange={(e) => setSelectedMic(e.target.value)} className="px-3 py-2 rounded-xl bg-zinc-900 border border-white/10 text-xs text-zinc-200 outline-none">
                            <option value="">Default Microphone</option>
                            {devices.mics.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || "Microphone"}</option>)}
                        </select>
                        <select value={selectedSpeaker} onChange={(e) => setSelectedSpeaker(e.target.value)} className="px-3 py-2 rounded-xl bg-zinc-900 border border-white/10 text-xs text-zinc-200 outline-none">
                            <option value="">Default Speaker</option>
                            {devices.speakers.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || "Speaker"}</option>)}
                        </select>
                    </div>
                </div>

                {/* Meeting Details & Join CTA */}
                <div className="lg:col-span-2 bg-zinc-950 border border-white/10 rounded-3xl p-6 space-y-5">
                    {loadingMeta ? (
                        <div className="py-12 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-cyan-400" /></div>
                    ) : (
                        <>
                            <div>
                                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono uppercase bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                                    {meeting?.meetingType || "Team Meeting"}
                                </span>
                                <h1 className="text-xl font-bold text-white mt-2">{meeting?.title || "Team Meeting"}</h1>
                                <p className="text-xs text-zinc-400 mt-1">
                                    Host: {meeting?.organizer?.name} • {meeting?.participants?.length || 0} invited
                                </p>
                                {meeting?.startTime && (
                                    <p className="text-xs text-zinc-400 mt-1">
                                        {moment(meeting.startTime).format("MMM D, YYYY • HH:mm")} – {moment(meeting.endTime).format("HH:mm")}
                                    </p>
                                )}
                            </div>

                            {meeting?.agenda && (
                                <div className="p-3.5 rounded-2xl bg-zinc-900/70 border border-white/5 text-xs text-zinc-300">
                                    <p className="text-[10px] font-mono uppercase text-zinc-500 mb-1">Agenda</p>
                                    <p className="line-clamp-4 whitespace-pre-wrap">{meeting.agenda}</p>
                                </div>
                            )}

                            <button
                                onClick={onJoin}
                                className="w-full py-3 rounded-2xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-sm font-bold hover:opacity-90 transition-opacity cursor-pointer shadow-[0_0_25px_rgba(56,189,248,0.3)]"
                            >
                                Join Meeting Now
                            </button>
                        </>
                    )}
                </div>
            </div>
        </div>
    </div>
);

// ==================== ACTIVE LIVEKIT CONFERENCE WORKSPACE ====================
const ConferenceWorkspace = ({ meetingId, meeting, setMeeting, isHost, user, socket, devices, onLeave }) => {
    const connectionState = useConnectionState();
    const { localParticipant } = useLocalParticipant();
    const participants = useParticipants();
    const tracks = useTracks([
        { source: Track.Source.Camera, withPlaceholder: true },
        { source: Track.Source.ScreenShare, withPlaceholder: false },
    ]);

    const [rightTab, setRightTab] = useState(null); // null | "participants" | "chat" | "info"
    const [pinnedIdentity, setPinnedIdentity] = useState(null);
    const [handRaised, setHandRaised] = useState(false);
    const [raisedHands, setRaisedHands] = useState({});
    const [floatingReactions, setFloatingReactions] = useState([]);
    const [showReactions, setShowReactions] = useState(false);
    const [chatMessages, setChatMessages] = useState([]);
    const [chatInput, setChatInput] = useState("");
    const [unreadChat, setUnreadChat] = useState(0);
    const [partSearch, setPartSearch] = useState("");
    const [elapsed, setElapsed] = useState(0);
    const [copied, setCopied] = useState(false);
    const [confirmLeave, setConfirmLeave] = useState(false);
    const chatEndRef = useRef(null);

    const micOn = localParticipant?.isMicrophoneEnabled;
    const camOn = localParticipant?.isCameraEnabled;
    const screenOn = localParticipant?.isScreenShareEnabled;

    // Timer
    useEffect(() => {
        const t = setInterval(() => setElapsed((s) => s + 1), 1000);
        return () => clearInterval(t);
    }, []);

    // Load initial persistent chat & join Socket.IO meeting room
    useEffect(() => {
        axiosInstance.get(API_PATHS.MEETINGS.CHAT(meetingId)).then((res) => {
            setChatMessages(res.data?.messages || []);
        }).catch(() => {});

        if (socket) {
            socket.emit("meeting:join-room", meetingId);
            const onHand = ({ userId, userName, raised }) => {
                setRaisedHands((prev) => {
                    const next = { ...prev };
                    if (raised) next[userId] = userName;
                    else delete next[userId];
                    return next;
                });
            };
            const onReaction = ({ userName, emoji }) => {
                const id = `${Date.now()}-${Math.random()}`;
                setFloatingReactions((prev) => [...prev, { id, userName, emoji }]);
                setTimeout(() => {
                    setFloatingReactions((prev) => prev.filter((r) => r.id !== id));
                }, 2800);
            };
            const onChat = ({ message }) => {
                setChatMessages((prev) => (prev.some((m) => m._id === message._id) ? prev : [...prev, message]));
                if (rightTab !== "chat") setUnreadChat((c) => c + 1);
                setTimeout(() => chatEndRef.current?.scrollIntoView({ behavior: "smooth" }), 50);
            };
            const onLocked = ({ isLocked }) => {
                setMeeting((m) => (m ? { ...m, isLocked } : m));
                toast(isLocked ? "Meeting locked by host" : "Meeting unlocked by host");
            };
            const onKicked = () => {
                toast.error("You were removed from the meeting by the host");
                onLeave();
            };
            const onEnded = () => {
                toast("Meeting ended by host");
                onLeave();
            };

            socket.on("meeting:hand-raise", onHand);
            socket.on("meeting:reaction", onReaction);
            socket.on("meeting:chat", onChat);
            socket.on("meeting:locked", onLocked);
            socket.on("meeting:kicked", onKicked);
            socket.on("meeting:ended", onEnded);
            return () => {
                socket.emit("meeting:leave-room", meetingId);
                socket.off("meeting:hand-raise", onHand);
                socket.off("meeting:reaction", onReaction);
                socket.off("meeting:chat", onChat);
                socket.off("meeting:locked", onLocked);
                socket.off("meeting:kicked", onKicked);
                socket.off("meeting:ended", onEnded);
            };
        }
    }, [socket, meetingId]);

    const toggleMic = async () => {
        try {
            await localParticipant?.setMicrophoneEnabled(!micOn);
        } catch {
            toast.error("Unable to toggle microphone");
        }
    };

    const toggleCam = async () => {
        try {
            await localParticipant?.setCameraEnabled(!camOn);
        } catch {
            toast.error("Unable to toggle camera");
        }
    };

    const toggleScreenShare = async () => {
        try {
            await localParticipant?.setScreenShareEnabled(!screenOn);
        } catch (err) {
            if (err?.name !== "NotAllowedError") {
                toast.error("Screen sharing failed");
            }
        }
    };

    const toggleHand = () => {
        const next = !handRaised;
        setHandRaised(next);
        socket?.emit("meeting:hand-raise", { meetingId, raised: next });
    };

    const sendReaction = (emoji) => {
        setShowReactions(false);
        socket?.emit("meeting:reaction", { meetingId, emoji });
    };

    const handleSendChat = async (e) => {
        e.preventDefault();
        if (!chatInput.trim()) return;
        try {
            const text = chatInput.trim();
            setChatInput("");
            await axiosInstance.post(API_PATHS.MEETINGS.CHAT(meetingId), { text });
        } catch {
            toast.error("Failed to send message");
        }
    };

    const handleToggleLock = async () => {
        try {
            await axiosInstance.post(API_PATHS.MEETINGS.LOCK(meetingId), {});
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to toggle lock");
        }
    };

    const handleEndForAll = async () => {
        try {
            await axiosInstance.post(API_PATHS.MEETINGS.END(meetingId));
            onLeave();
        } catch (err) {
            toast.error(err.response?.data?.message || "Failed to end meeting");
        }
    };

    const [page, setPage] = useState(0);
    const PAGE_SIZE = 12;

    const screenTracks = tracks.filter((t) => t.source === Track.Source.ScreenShare && t.publication?.track);
    const cameraTracks = tracks.filter((t) => t.source === Track.Source.Camera);

    // Always build tiles from connected participants (includes localParticipant even if camera is off/denied)
    const participantEntries = useMemo(() => {
        const seen = new Set();
        const unique = [];
        for (const p of participants) {
            if (!p?.identity || seen.has(p.identity)) continue;
            seen.add(p.identity);
            const trackRef = cameraTracks.find((t) => t.participant.identity === p.identity) || null;
            const matchedUser =
                p.isLocal
                    ? user
                    : meeting?.participants?.find((mp) => String(mp.user?._id || mp.user) === String(p.identity))?.user;
            unique.push({
                participant: p,
                trackRef,
                profileImageUrl: matchedUser?.profileImageUrl || "",
            });
        }
        return unique.sort((a, b) => {
            if (a.participant.isSpeaking !== b.participant.isSpeaking) {
                return a.participant.isSpeaking ? -1 : 1;
            }
            if (a.participant.isLocal !== b.participant.isLocal) {
                return a.participant.isLocal ? -1 : 1;
            }
            return 0;
        });
    }, [participants, cameraTracks, meeting?.participants, user]);

    const totalPages = Math.max(1, Math.ceil(participantEntries.length / PAGE_SIZE));
    const safePage = Math.min(page, totalPages - 1);
    const visibleEntries =
        participantEntries.length > PAGE_SIZE
            ? participantEntries.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE)
            : participantEntries;

    const pinnedEntry = participantEntries.find((e) => e.participant.identity === pinnedIdentity);
    const isSingle = visibleEntries.length === 1 && screenTracks.length === 0 && !pinnedEntry;

    const gridCols = useMemo(() => {
        const count = visibleEntries.length;
        if (count <= 1) return "grid-cols-1 w-full max-w-4xl mx-auto my-auto";
        if (count === 2) return "grid-cols-1 md:grid-cols-2 w-full max-w-6xl mx-auto my-auto";
        if (count <= 4) return "grid-cols-1 sm:grid-cols-2 w-full max-w-6xl mx-auto";
        if (count <= 9) return "grid-cols-2 lg:grid-cols-3 w-full";
        return "grid-cols-2 md:grid-cols-3 xl:grid-cols-4 w-full";
    }, [visibleEntries.length]);

    const fmtTime = (s) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

    return (
        <>
            {/* Top Bar */}
            <header className="h-14 px-4 sm:px-6 border-b border-white/10 bg-zinc-950/90 flex items-center justify-between gap-3 flex-shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                    <div className="w-7 h-7 rounded-xl bg-gradient-to-tr from-cyan-500 to-blue-600 flex items-center justify-center text-white flex-shrink-0">
                        <Video className="w-3.5 h-3.5" />
                    </div>
                    <h1 className="text-sm font-bold text-white truncate">{meeting?.title || "Team Meeting"}</h1>
                    {meeting?.isLocked && (
                        <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-[10px] text-amber-300 flex items-center gap-1">
                            <Lock className="w-3 h-3" /> Locked
                        </span>
                    )}
                </div>

                <div className="flex items-center gap-3 text-xs">
                    <span className={`px-2.5 py-1 rounded-full font-mono text-[10px] uppercase border ${
                        connectionState === ConnectionState.Connected
                            ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                            : "bg-amber-500/15 text-amber-300 border-amber-500/30"
                    }`}>
                        {connectionState === ConnectionState.Connected ? `LIVE • ${fmtTime(elapsed)}` : connectionState}
                    </span>
                    <button
                        onClick={() => document.documentElement.requestFullscreen?.().catch(() => {})}
                        className="hidden sm:flex p-1.5 rounded-xl bg-zinc-900 text-zinc-400 hover:text-white cursor-pointer"
                        title="Fullscreen"
                    >
                        <Maximize2 className="w-3.5 h-3.5" />
                    </button>
                </div>
            </header>

            {/* Main Area + Collapsible Side Panel */}
            <div className="flex-1 flex overflow-hidden relative">
                {/* Floating Emoji Reactions */}
                <div className="pointer-events-none fixed bottom-24 left-1/2 -translate-x-1/2 flex gap-3 z-40">
                    {floatingReactions.map((r) => (
                        <div key={r.id} className="px-3 py-1.5 rounded-full bg-zinc-900/90 border border-white/10 text-sm animate-bounce shadow-lg">
                            <span>{r.emoji}</span> <span className="text-[11px] text-zinc-300">{r.userName}</span>
                        </div>
                    ))}
                </div>

                {/* Video Stage */}
                <div className="flex-1 p-3 sm:p-4 overflow-y-auto flex flex-col gap-3">
                    {/* Prominent Screen Share */}
                    {screenTracks.length > 0 && (
                        <div className="w-full h-[55vh] bg-zinc-950 border border-cyan-500/30 rounded-3xl overflow-hidden relative">
                            <VideoTrack trackRef={screenTracks[0]} className="w-full h-full object-contain" />
                            <div className="absolute top-3 left-3 px-3 py-1 rounded-full bg-zinc-950/80 border border-white/10 text-xs text-cyan-300">
                                {screenTracks[0].participant.name || "Participant"} is sharing screen
                            </div>
                        </div>
                    )}

                    {/* Pinned Participant */}
                    {pinnedEntry && screenTracks.length === 0 && (
                        <div className="w-full h-[50vh] bg-zinc-950 border border-cyan-500/40 rounded-3xl overflow-hidden relative">
                            <ParticipantVideoCard
                                participant={pinnedEntry.participant}
                                trackRef={pinnedEntry.trackRef}
                                profileImageUrl={pinnedEntry.profileImageUrl}
                                isSingle={true}
                                isPinned={true}
                                onTogglePin={() => setPinnedIdentity(null)}
                                raisedHand={!!raisedHands[pinnedEntry.participant.identity]}
                            />
                        </div>
                    )}

                    {/* Dynamic Responsive Participant Grid */}
                    <div className={`grid gap-3 ${isSingle ? "flex-1 items-center" : "auto-rows-fr"} ${gridCols}`}>
                        {visibleEntries.map((entry) => (
                            <ParticipantVideoCard
                                key={entry.participant.identity}
                                participant={entry.participant}
                                trackRef={entry.trackRef}
                                profileImageUrl={entry.profileImageUrl}
                                isSingle={isSingle}
                                isPinned={pinnedIdentity === entry.participant.identity}
                                onTogglePin={() =>
                                    setPinnedIdentity((p) =>
                                        p === entry.participant.identity ? null : entry.participant.identity
                                    )
                                }
                                raisedHand={!!raisedHands[entry.participant.identity]}
                            />
                        ))}
                    </div>

                    {totalPages > 1 && (
                        <div className="flex items-center justify-center gap-2 pt-1">
                            <button
                                type="button"
                                disabled={safePage === 0}
                                onClick={() => setPage((p) => Math.max(0, p - 1))}
                                className="px-3 py-1 rounded-xl bg-zinc-900 border border-white/10 text-xs text-zinc-200 disabled:opacity-40 cursor-pointer"
                            >
                                Prev
                            </button>
                            <span className="text-xs text-zinc-400 font-mono">
                                Page {safePage + 1} / {totalPages} ({participantEntries.length} participants)
                            </span>
                            <button
                                type="button"
                                disabled={safePage >= totalPages - 1}
                                onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                                className="px-3 py-1 rounded-xl bg-zinc-900 border border-white/10 text-xs text-zinc-200 disabled:opacity-40 cursor-pointer"
                            >
                                Next
                            </button>
                        </div>
                    )}
                </div>

                {/* Right Collapsible Panel */}
                {rightTab && (
                    <aside className="w-full sm:w-80 lg:w-96 border-l border-white/10 bg-zinc-950/95 flex flex-col flex-shrink-0 z-30">
                        <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
                            <div className="flex gap-1.5">
                                {[
                                    { k: "participants", l: `People (${participants.length})` },
                                    { k: "chat", l: "Chat" },
                                    { k: "info", l: "Info" },
                                ].map((t) => (
                                    <button
                                        key={t.k}
                                        onClick={() => {
                                            setRightTab(t.k);
                                            if (t.k === "chat") setUnreadChat(0);
                                        }}
                                        className={`px-2.5 py-1 rounded-xl text-xs font-medium cursor-pointer ${
                                            rightTab === t.k ? "bg-cyan-500/20 text-cyan-300" : "text-zinc-400 hover:text-white"
                                        }`}
                                    >
                                        {t.l}
                                    </button>
                                ))}
                            </div>
                            <button onClick={() => setRightTab(null)} className="text-zinc-400 hover:text-white cursor-pointer">
                                ×
                            </button>
                        </div>

                        {rightTab === "participants" && (
                            <div className="flex-1 overflow-y-auto p-4 space-y-3">
                                <div className="relative">
                                    <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                                    <input
                                        type="text"
                                        value={partSearch}
                                        onChange={(e) => setPartSearch(e.target.value)}
                                        placeholder="Search participants..."
                                        className="w-full pl-8 pr-3 py-2 rounded-xl bg-zinc-900 border border-white/10 text-xs text-white outline-none"
                                    />
                                </div>
                                <div className="space-y-2">
                                    {participants
                                        .filter((p) => !partSearch.trim() || (p.name || "").toLowerCase().includes(partSearch.trim().toLowerCase()))
                                        .map((p) => {
                                            let meta = {};
                                            try { meta = JSON.parse(p.metadata || "{}"); } catch {}
                                            return (
                                                <div key={p.identity} className="p-2.5 rounded-2xl bg-zinc-900/70 border border-white/5 flex items-center justify-between gap-2 text-xs">
                                                    <div className="min-w-0">
                                                        <div className="flex items-center gap-1.5">
                                                            <span className="font-semibold text-white truncate">{p.name || "Participant"}</span>
                                                            {meta.isHost && <span className="px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300 text-[9px] font-mono">HOST</span>}
                                                            {raisedHands[p.identity] && <Hand className="w-3.5 h-3.5 text-amber-400" />}
                                                        </div>
                                                        <span className="text-[10px] text-zinc-500">{p.isMicrophoneEnabled ? "Mic on" : "Muted"}</span>
                                                    </div>
                                                    {isHost && p.identity !== String(user?._id) && (
                                                        <div className="flex items-center gap-1">
                                                            <button
                                                                onClick={() => axiosInstance.post(API_PATHS.MEETINGS.MUTE_PARTICIPANT(meetingId), { participantId: p.identity })}
                                                                title="Mute participant"
                                                                className="p-1.5 rounded-lg bg-zinc-800 text-zinc-300 hover:text-amber-300 cursor-pointer"
                                                            >
                                                                <VolumeX className="w-3.5 h-3.5" />
                                                            </button>
                                                            <button
                                                                onClick={() => axiosInstance.post(API_PATHS.MEETINGS.REMOVE_PARTICIPANT(meetingId), { participantId: p.identity })}
                                                                title="Remove participant"
                                                                className="p-1.5 rounded-lg bg-zinc-800 text-zinc-300 hover:text-red-400 cursor-pointer"
                                                            >
                                                                <UserX className="w-3.5 h-3.5" />
                                                            </button>
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })}
                                </div>
                            </div>
                        )}

                        {rightTab === "chat" && (
                            <div className="flex-1 flex flex-col overflow-hidden">
                                <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
                                    {chatMessages.length === 0 ? (
                                        <p className="text-xs text-zinc-500 text-center py-8">No messages yet.</p>
                                    ) : (
                                        chatMessages.map((m, idx) => (
                                            <div key={m._id || idx} className="p-2.5 rounded-2xl bg-zinc-900/70 border border-white/5 text-xs">
                                                <div className="flex items-center justify-between text-[10px] text-zinc-400 mb-0.5">
                                                    <span className="font-semibold text-cyan-300">{m.senderName}</span>
                                                    <span>{moment(m.createdAt).format("HH:mm")}</span>
                                                </div>
                                                <p className="text-zinc-200 break-words">{m.text}</p>
                                            </div>
                                        ))
                                    )}
                                    <div ref={chatEndRef} />
                                </div>
                                <form onSubmit={handleSendChat} className="p-3 border-t border-white/10 flex gap-2">
                                    <input
                                        type="text"
                                        value={chatInput}
                                        onChange={(e) => setChatInput(e.target.value)}
                                        placeholder="Send message to meeting..."
                                        className="flex-1 px-3 py-2 rounded-xl bg-zinc-900 border border-white/10 text-xs text-white outline-none"
                                    />
                                    <button type="submit" className="p-2 rounded-xl bg-cyan-500 text-zinc-950 cursor-pointer">
                                        <Send className="w-4 h-4" />
                                    </button>
                                </form>
                            </div>
                        )}

                        {rightTab === "info" && (
                            <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
                                <div className="p-3.5 rounded-2xl bg-zinc-900/70 border border-white/5 space-y-2">
                                    <p className="text-[10px] font-mono uppercase text-zinc-500">Meeting Link</p>
                                    <button
                                        onClick={() => {
                                            navigator.clipboard.writeText(window.location.href);
                                            setCopied(true);
                                            setTimeout(() => setCopied(false), 2000);
                                        }}
                                        className="w-full py-2 px-3 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 flex items-center justify-center gap-1.5 cursor-pointer"
                                    >
                                        {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                                        {copied ? "Copied Invite Link" : "Copy Meeting Link"}
                                    </button>
                                </div>
                                {isHost && (
                                    <div className="p-3.5 rounded-2xl bg-zinc-900/70 border border-white/5 space-y-2">
                                        <p className="text-[10px] font-mono uppercase text-zinc-500">Host Moderation</p>
                                        <button
                                            onClick={handleToggleLock}
                                            className="w-full py-2 px-3 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 flex items-center justify-center gap-1.5 cursor-pointer"
                                        >
                                            {meeting?.isLocked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                                            {meeting?.isLocked ? "Unlock Meeting" : "Lock Meeting"}
                                        </button>
                                        <button
                                            onClick={handleEndForAll}
                                            className="w-full py-2 px-3 rounded-xl bg-red-500/20 border border-red-500/30 text-red-300 flex items-center justify-center gap-1.5 cursor-pointer"
                                        >
                                            <Power className="w-3.5 h-3.5" /> End Meeting for Everyone
                                        </button>
                                    </div>
                                )}
                                {meeting?.agenda && (
                                    <div className="p-3.5 rounded-2xl bg-zinc-900/70 border border-white/5">
                                        <p className="text-[10px] font-mono uppercase text-zinc-500 mb-1">Agenda</p>
                                        <p className="text-zinc-300 whitespace-pre-wrap">{meeting.agenda}</p>
                                    </div>
                                )}
                            </div>
                        )}
                    </aside>
                )}
            </div>

            {/* Bottom Control Bar */}
            <footer className="h-20 px-4 border-t border-white/10 bg-zinc-950/95 flex items-center justify-center gap-2 sm:gap-3 flex-shrink-0 relative">
                <button onClick={toggleMic} className={`p-3 rounded-2xl cursor-pointer transition-colors ${micOn ? "bg-zinc-900 border border-white/10 text-white hover:bg-zinc-800" : "bg-red-500/20 border border-red-500/30 text-red-300"}`} title="Toggle Microphone">
                    {micOn ? <Mic className="w-5 h-5" /> : <MicOff className="w-5 h-5" />}
                </button>
                <button onClick={toggleCam} className={`p-3 rounded-2xl cursor-pointer transition-colors ${camOn ? "bg-zinc-900 border border-white/10 text-white hover:bg-zinc-800" : "bg-red-500/20 border border-red-500/30 text-red-300"}`} title="Toggle Camera">
                    {camOn ? <Video className="w-5 h-5" /> : <VideoOff className="w-5 h-5" />}
                </button>
                <button onClick={toggleScreenShare} className={`p-3 rounded-2xl cursor-pointer transition-colors ${screenOn ? "bg-cyan-500/20 border border-cyan-500/40 text-cyan-300" : "bg-zinc-900 border border-white/10 text-white hover:bg-zinc-800"}`} title="Share Screen">
                    <MonitorUp className="w-5 h-5" />
                </button>
                <button onClick={toggleHand} className={`p-3 rounded-2xl cursor-pointer transition-colors ${handRaised ? "bg-amber-500/20 border border-amber-500/40 text-amber-300" : "bg-zinc-900 border border-white/10 text-white hover:bg-zinc-800"}`} title="Raise Hand">
                    <Hand className="w-5 h-5" />
                </button>

                <div className="relative">
                    <button onClick={() => setShowReactions((v) => !v)} className="p-3 rounded-2xl bg-zinc-900 border border-white/10 text-white hover:bg-zinc-800 cursor-pointer" title="Reactions">
                        <Smile className="w-5 h-5" />
                    </button>
                    {showReactions && (
                        <div className="absolute bottom-16 left-1/2 -translate-x-1/2 bg-zinc-900 border border-white/10 rounded-2xl p-2 flex gap-2 shadow-2xl z-50">
                            {REACTIONS.map((em) => (
                                <button key={em} onClick={() => sendReaction(em)} className="text-lg hover:scale-125 transition-transform cursor-pointer">
                                    {em}
                                </button>
                            ))}
                        </div>
                    )}
                </div>

                <button onClick={() => setRightTab((t) => (t === "participants" ? null : "participants"))} className={`p-3 rounded-2xl cursor-pointer transition-colors ${rightTab === "participants" ? "bg-cyan-500/20 border border-cyan-500/40 text-cyan-300" : "bg-zinc-900 border border-white/10 text-white hover:bg-zinc-800"}`} title="Participants">
                    <Users className="w-5 h-5" />
                </button>
                <button onClick={() => { setRightTab((t) => (t === "chat" ? null : "chat")); setUnreadChat(0); }} className={`relative p-3 rounded-2xl cursor-pointer transition-colors ${rightTab === "chat" ? "bg-cyan-500/20 border border-cyan-500/40 text-cyan-300" : "bg-zinc-900 border border-white/10 text-white hover:bg-zinc-800"}`} title="Meeting Chat">
                    <MessageSquare className="w-5 h-5" />
                    {unreadChat > 0 && (
                        <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-cyan-500 text-zinc-950 text-[10px] font-bold flex items-center justify-center">
                            {unreadChat}
                        </span>
                    )}
                </button>
                <button onClick={() => setRightTab((t) => (t === "info" ? null : "info"))} className={`hidden sm:flex p-3 rounded-2xl cursor-pointer transition-colors ${rightTab === "info" ? "bg-cyan-500/20 border border-cyan-500/40 text-cyan-300" : "bg-zinc-900 border border-white/10 text-white hover:bg-zinc-800"}`} title="Meeting Settings & Info">
                    <Settings className="w-5 h-5" />
                </button>

                <button onClick={() => setConfirmLeave(true)} className="px-4 py-3 rounded-2xl bg-red-500 hover:bg-red-600 text-white font-semibold text-xs flex items-center gap-1.5 cursor-pointer" title="Leave Meeting">
                    <PhoneOff className="w-4 h-4" />
                    <span className="hidden sm:inline">Leave</span>
                </button>
            </footer>

            {/* Leave Confirmation */}
            {confirmLeave && (
                <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4" onClick={() => setConfirmLeave(false)}>
                    <div onClick={(e) => e.stopPropagation()} className="bg-zinc-950 border border-white/15 rounded-3xl max-w-sm w-full p-6 space-y-4">
                        <h3 className="text-base font-bold text-white">Leave Meeting?</h3>
                        <p className="text-xs text-zinc-400">Are you sure you want to leave this LiveKit meeting room?</p>
                        <div className="flex justify-end gap-2">
                            <button onClick={() => setConfirmLeave(false)} className="px-4 py-2 rounded-xl bg-zinc-900 text-xs text-zinc-300 cursor-pointer">Stay</button>
                            <button onClick={onLeave} className="px-4 py-2 rounded-xl bg-red-500 text-white text-xs font-semibold cursor-pointer">Leave Meeting</button>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
};

// ==================== PARTICIPANT VIDEO TILE ====================
const ParticipantVideoCard = ({
    participant,
    trackRef,
    profileImageUrl = "",
    isSingle = false,
    isPinned,
    onTogglePin,
    raisedHand,
}) => {
    const p = participant || trackRef?.participant;
    if (!p) return null;
    const hasVideo = !!(trackRef?.publication?.track && !trackRef?.publication?.isMuted);
    let meta = {};
    try { meta = JSON.parse(p.metadata || "{}"); } catch {}

    return (
        <div
            className={`relative bg-zinc-950 rounded-3xl overflow-hidden border transition-all flex items-center justify-center w-full ${
                isSingle ? "aspect-video max-h-[72vh] min-h-[260px] sm:min-h-[380px]" : "aspect-video min-h-[180px]"
            } ${
                p.isSpeaking ? "border-cyan-400 shadow-[0_0_25px_rgba(56,189,248,0.25)]" : "border-white/10"
            }`}
        >
            {hasVideo ? (
                <VideoTrack
                    trackRef={trackRef}
                    className={`w-full h-full object-cover ${p.isLocal ? "scale-x-[-1]" : ""}`}
                />
            ) : (
                <div className="flex flex-col items-center gap-2.5 px-4 text-center">
                    {profileImageUrl ? (
                        <img
                            src={profileImageUrl}
                            alt={p.name || "Participant"}
                            className={`${isSingle ? "w-24 h-24" : "w-16 h-16"} rounded-3xl object-cover border border-white/15 shadow-lg`}
                        />
                    ) : (
                        <div
                            className={`${isSingle ? "w-24 h-24 text-3xl" : "w-16 h-16 text-xl"} rounded-3xl bg-gradient-to-tr from-cyan-500 to-blue-600 flex items-center justify-center text-white font-bold uppercase shadow-lg`}
                        >
                            {(p.name || "?").charAt(0)}
                        </div>
                    )}
                    <div className="space-y-0.5">
                        <p className="text-sm font-semibold text-white">{p.name || "Participant"}</p>
                        <p className="text-[11px] text-zinc-400 flex items-center justify-center gap-1">
                            <VideoOff className="w-3 h-3" /> Camera is off
                        </p>
                    </div>
                </div>
            )}

            {/* Top right pin & raised hand */}
            <div className="absolute top-3 right-3 flex items-center gap-1.5">
                {raisedHand && (
                    <span className="p-1.5 rounded-xl bg-amber-500/20 border border-amber-500/40 text-amber-300">
                        <Hand className="w-3.5 h-3.5" />
                    </span>
                )}
                <button
                    onClick={onTogglePin}
                    className="p-1.5 rounded-xl bg-zinc-950/75 border border-white/10 text-zinc-300 hover:text-white cursor-pointer"
                    title={isPinned ? "Unpin" : "Pin"}
                >
                    {isPinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
                </button>
            </div>

            {/* Bottom name & mic badge */}
            <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-2">
                <div className="px-2.5 py-1 rounded-xl bg-zinc-950/80 backdrop-blur-md border border-white/10 flex items-center gap-1.5 text-xs text-white truncate">
                    <span className="truncate">{p.name || "Participant"}</span>
                    {p.isLocal && <span className="text-[9px] font-mono text-emerald-400">YOU</span>}
                    {meta.isHost && <span className="text-[9px] font-mono text-cyan-400">HOST</span>}
                </div>
                <span className={`p-1.5 rounded-xl bg-zinc-950/80 border border-white/10 ${p.isMicrophoneEnabled ? "text-emerald-400" : "text-red-400"}`}>
                    {p.isMicrophoneEnabled ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
                </span>
            </div>
        </div>
    );
};

export default MeetingRoom;
