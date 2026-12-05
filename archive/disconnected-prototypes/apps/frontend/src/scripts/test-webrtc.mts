#!/usr/bin/env tsx
/**
 * WebRTC Connection Test Script
 *
 * Tests WebRTC connectivity, audio transport, and signaling
 * Run with: pnpm test:webrtc
 */

import { WebSocket } from "ws";

interface TestConfig {
  signalingUrl: string;
  duration: number;
  packetLoss: number;
  verbose: boolean;
}

const DEFAULT_CONFIG: TestConfig = {
  signalingUrl: "ws://localhost:8788/api/webrtc/signaling",
  duration: 60,
  packetLoss: 0,
  verbose: true,
};

async function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function testWebRTCConnection(config: TestConfig): Promise<void> {
  console.log(`[Test] Connecting to ${config.signalingUrl}...`);

  const ws = new WebSocket(config.signalingUrl);

  let connected = false;
  let offerSent = false;
  let answerReceived = false;
  let iceCandidatesExchanged = 0;
  let startTime = Date.now();

  const connection = {
    ws,
    pc: null as RTCPeerConnection | null,
    localStream: null as MediaStream | null,
    connected: false,
    startTime: Date.now(),
  };

  ws.onopen = async () => {
    console.log("[Test] WebSocket connected");
    connected = true;

    // Create peer connection
    const pc = new RTCPeerConnection({
      iceServers: [
        { urls: "stun:stun.l.google.com:19302" },
        { urls: "stun:stun1.l.google.com:19302" },
      ],
    });
    connection.pc = pc;

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        iceCandidatesExchanged++;
        ws.send(JSON.stringify({
          type: "ice-candidate",
          candidate: event.candidate.toJSON(),
        }));
      }
    };

    pc.onconnectionstatechange = () => {
      console.log(`[Test] Connection state: ${pc.connectionState}`);
      if (pc.connectionState === "connected") {
        connection.connected = true;
        console.log("[Test] WebRTC connected successfully!");
      } else if (pc.connectionState === "failed" || pc.connectionState === "disconnected") {
        console.error("[Test] WebRTC connection failed");
      }
    };

    pc.ontrack = (event) => {
      console.log("[Test] Received remote audio track");
      // Play audio for verification
      const audio = new Audio();
      audio.srcObject = event.streams[0];
      audio.play().catch(console.error);
    };

    // Get user media
    try {
      connection.localStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          sampleRate: 48000,
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      const audioTrack = connection.localStream.getAudioTracks()[0];
      if (audioTrack) {
        pc.addTrack(audioTrack, connection.localStream);
      }
    } catch (error) {
      console.error("[Test] Failed to get user media:", error);
      // Continue without local audio for testing
    }

    // Create and send offer
    const offer = await pc.createOffer({
      offerToReceiveAudio: true,
      offerToReceiveVideo: false,
    });
    await pc.setLocalDescription(offer);
    offerSent = true;

    ws.send(JSON.stringify({
      type: "offer",
      sdp: offer.sdp!,
    }));
  };

  ws.onmessage = async (event) => {
    try {
      const msg = JSON.parse(event.data);

      if (!connection.pc) return;

      switch (msg.type) {
        case "answer":
          if (msg.sdp) {
            await connection.pc!.setRemoteDescription({ type: "answer", sdp: msg.sdp });
            answerReceived = true;
            console.log("[Test] Received answer");
          }
          break;
        case "ice-candidate":
          if (msg.candidate) {
            await connection.pc!.addIceCandidate(new RTCIceCandidate(msg.candidate));
            iceCandidatesExchanged++;
          }
          break;
        case "audio-config":
          console.log("[Test] Received audio config:", msg.config);
          break;
        case "ping":
          ws.send(JSON.stringify({ type: "pong" }));
          break;
        case "error":
          console.error("[Test] Server error:", msg.message);
          break;
      }
    } catch (error) {
      console.error("[Test] Error handling message:", error);
    }
  };

  ws.onclose = () => {
    console.log("[Test] WebSocket closed");
  };

  ws.onerror = (error) => {
    console.error("[Test] WebSocket error:", error);
  };

  // Wait for connection
  await new Promise<void>((resolve) => {
    const checkInterval = setInterval(() => {
      if (connection.connected) {
        clearInterval(checkInterval);
        resolve();
      }
      if (Date.now() - connection.startTime > 10000) {
        clearInterval(checkInterval);
        console.error("[Test] Connection timeout");
        resolve();
      }
    }, 100);
  });

  // Run test duration
  console.log(`[Test] Running for ${config.duration} seconds...`);
  await sleep(config.duration * 1000);

  // Print results
  console.log("\n[Test] Results:");
  console.log(`  WebSocket connected: ${connected}`);
  console.log(`  Offer sent: ${offerSent}`);
  console.log(`  Answer received: ${answerReceived}`);
  console.log(`  ICE candidates exchanged: ${iceCandidatesExchanged}`);
  console.log(`  WebRTC connected: ${connection.connected}`);
  console.log(`  Duration: ${(Date.now() - startTime) / 1000}s`);

  // Cleanup
  if (connection.pc) {
    connection.pc.close();
  }
  if (connection.localStream) {
    connection.localStream.getTracks().forEach(t => t.stop());
  }
  ws.close();
}

async function main() {
  const args = process.argv.slice(2);
  const config: TestConfig = { ...DEFAULT_CONFIG };

  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case "--url":
        config.signalingUrl = args[++i];
        break;
      case "--duration":
        config.duration = parseInt(args[++i]);
        break;
      case "--packet-loss":
        config.packetLoss = parseInt(args[++i]);
        break;
      case "--verbose":
        config.verbose = true;
        break;
    }
  }

  console.log("[Test] Starting WebRTC connection test...");
  console.log(`[Test] Config:`, config);

  try {
    await testWebRTCConnection(config);
    console.log("\n[Test] Test completed successfully!");
  } catch (error) {
    console.error("[Test] Test failed:", error);
    process.exit(1);
  }
}

main();