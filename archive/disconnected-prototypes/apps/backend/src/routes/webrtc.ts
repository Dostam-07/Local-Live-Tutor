/**
 * WebRTC signaling routes for real-time audio transport.
 *
 * This provides the signaling layer for establishing WebRTC peer connections
 * between the frontend and the backend audio processing pipeline.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { Errors } from "../errors.js";
import type { AppDeps } from "./index.js";
import { WebSocket } from "ws";

const iceCandidateSchema = z.object({
  candidate: z.string(),
  sdpMid: z.string().optional(),
  sdpMLineIndex: z.number().optional(),
});

const offerSchema = z.object({
  sdp: z.string(),
  type: z.literal("offer"),
});

const answerSchema = z.object({
  sdp: z.string(),
  type: z.literal("answer"),
});

const signalingMessageSchema = z.union([
  z.object({ type: z.literal("offer"), sdp: z.string() }),
  z.object({ type: z.literal("answer"), sdp: z.string() }),
  z.object({ type: z.literal("ice-candidate"), candidate: iceCandidateSchema }),
  z.object({ type: z.literal("start") }),
  z.object({ type: z.literal("stop") }),
  z.object({ type: z.literal("audio-config" }).passthrough()),
  z.object({ type: z.literal("ping") }),
  z.object({ type: z.literal("pong") }),
]);

interface SignalingConnection {
  ws: WebSocket;
  pc: RTCPeerConnection | null;
  sessionId: string | null;
  isAlive: boolean;
}

export async function registerWebRTCRoutes(
  app: FastifyInstance,
  deps: AppDeps,
): Promise<void> {
  // WebSocket endpoint for WebRTC signaling
  app.get("/api/webrtc/signaling", { websocket: true }, (connection, req) => {
    const ws = connection.socket;
    const conn: SignalingConnection = {
      ws,
      pc: null,
      sessionId: null,
      isAlive: true,
    };

    // Heartbeat
    const pingInterval = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) {
        if (!conn.isAlive) {
          ws.terminate();
          clearInterval(pingInterval);
          return;
        }
        conn.isAlive = false;
        ws.send(JSON.stringify({ type: "ping" }));
      } else {
        clearInterval(pingInterval);
      }
    }, 10000);

    ws.on("pong", () => {
      conn.isAlive = true;
    });

    ws.on("message", async (data) => {
      try {
        const msg = JSON.parse(data.toString());
        await handleSignalingMessage(conn, msg, deps);
      } catch (error) {
        console.error("[WebRTC] Invalid message:", error);
        ws.send(JSON.stringify({ type: "error", message: "Invalid message format" }));
      }
    });

    ws.on("close", () => {
      clearInterval(pingInterval);
      if (conn.pc) {
        conn.pc.close();
      }
    });

    ws.on("error", (error) => {
      console.error("[WebRTC] WebSocket error:", error);
    });

    // Send initial config
    ws.send(JSON.stringify({
      type: "audio-config",
      config: {
        sampleRate: 48000,
        channels: 1,
        frameDuration: 20,
        bitrate: 32000,
      },
    }));
  });

  // REST endpoint for session-based signaling (alternative to WebSocket)
  app.post("/api/webrtc/offer", async (request, reply) => {
    const parsed = offerSchema.safeParse(request.body);
    if (!parsed.success) throw Errors.validation(parsed.error.flatten());

    // This would be used with a session-based approach
    // For now, return a placeholder
    reply.status(501).send({ error: "Use WebSocket signaling endpoint" });
  });
}

async function handleSignalingMessage(
  conn: SignalingConnection,
  msg: unknown,
  deps: AppDeps,
): Promise<void> {
  const parsed = signalingMessageSchema.safeParse(msg);
  if (!parsed.success) {
    conn.ws.send(JSON.stringify({ type: "error", message: "Invalid signaling message" }));
    return;
  }

  const message = parsed.data;

  switch (message.type) {
    case "offer": {
      if (conn.pc) {
        conn.pc.close();
      }

      const pc = new RTCPeerConnection({
        iceServers: [
          { urls: "stun:stun.l.google.com:19302" },
          { urls: "stun:stun1.l.google.com:19302" },
        ],
      });

      conn.pc = pc;

      // Handle ICE candidates from peer
      pc.onicecandidate = (event) => {
        if (event.candidate && conn.ws.readyState === 1) {
          conn.ws.send(JSON.stringify({
            type: "ice-candidate",
            candidate: event.candidate.toJSON(),
          }));
        }
      };

      // Handle incoming audio track from client
      pc.ontrack = (event) => {
        const [remoteStream] = event.streams;
        if (remoteStream) {
          // Forward audio to processing pipeline
          handleIncomingAudio(remoteStream, deps);
        }
      };

      pc.onconnectionstatechange = () => {
        console.log("[WebRTC] Connection state:", pc.connectionState);
        if (pc.connectionState === "failed" || pc.connectionState === "disconnected") {
          // Attempt restart or cleanup
        }
      };

      try {
        await pc.setRemoteDescription({ type: "offer", sdp: message.sdp });
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);

        if (conn.ws.readyState === 1) {
          conn.ws.send(JSON.stringify({
            type: "answer",
            sdp: pc.localDescription!.sdp,
          }));
        }
      } catch (error) {
        console.error("[WebRTC] Offer handling failed:", error);
        conn.ws.send(JSON.stringify({ type: "error", message: "Failed to process offer" }));
      }
      break;
    }

    case "answer": {
      if (conn.pc) {
        try {
          await conn.pc.setRemoteDescription({ type: "answer", sdp: message.sdp });
        } catch (error) {
          console.error("[WebRTC] Answer handling failed:", error);
        }
      }
      break;
    }

    case "ice-candidate": {
      if (conn.pc) {
        try {
          await conn.pc.addIceCandidate(new RTCIceCandidate(message.candidate));
        } catch (error) {
          console.error("[WebRTC] ICE candidate failed:", error);
        }
      }
      break;
    }

    case "start": {
      // Client wants to start audio capture
      console.log("[WebRTC] Client started capture");
      break;
    }

    case "stop": {
      // Client stopped capture
      console.log("[WebRTC] Client stopped capture");
      break;
    }
  }
}

function handleIncomingAudio(
  stream: MediaStream,
  deps: AppDeps,
): void {
  // Get the audio track
  const audioTrack = stream.getAudioTracks()[0];
  if (!audioTrack) return;

  // Create an audio context for processing
  const audioContext = new AudioContext({ sampleRate: 48000 });
  const source = audioContext.createMediaStreamSource(stream);

  // Connect to audio worklet for VAD/ASR processing
  // This is where we'd pipe audio to Silero VAD + Whisper.cpp

  console.log("[WebRTC] Audio stream received, ready for processing");
}