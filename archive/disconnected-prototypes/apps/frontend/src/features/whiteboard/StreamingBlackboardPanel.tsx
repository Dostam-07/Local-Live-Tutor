/**
 * Streaming Blackboard Panel — Frontend Component with Speech Synchronization
 *
 * Renders blackboard operations synchronized with TTS playback.
 * Operations appear when their corresponding speech token has been played.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { BlackboardRenderer } from "../../../backend/src/services/blackboard/streamingBlackboard";
import { TtsBlackboardSync } from "../../../backend/src/services/tts/streamingTts";
import type { BlackboardOperation } from "../../../backend/src/services/blackboard/streamingBlackboard";

interface StreamingBlackboardPanelProps {
  /** TTS sync instance for speech synchronization */
  ttsSync: TtsBlackboardSync;
  /** Initial operations to render */
  initialOps?: BlackboardOperation[];
  /** Callback when operation is rendered */
  onOpRendered?: (op: any) => void;
  /** Callback when sync state changes */
  onSyncChange?: (state: any) => void;
  /** Canvas className */
  className?: string;
  /** Canvas style */
  style?: React.CSSProperties;
}

export function StreamingBlackboardPanel({
  ttsSync,
  initialOps = [],
  onOpRendered,
  onSyncChange,
  className = "",
  style = {},
}: StreamingBlackboardPanelProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<BlackboardRenderer | null>(null);
  const [syncState, setSyncState] = useState({
    playedTokenIndex: 0,
    pendingOpsCount: 0,
    nextOpTokenIndex: null as number | null,
  });
  const [renderedOpsCount, setRenderedOpsCount] = useState(0);

  // Initialize renderer
  useEffect(() => {
    if (!canvasRef.current) return;

    const sync = ttsSync;
    const renderer = new BlackboardRenderer(sync);
    renderer.setCanvas(canvasRef.current!);

    // Add initial ops
    initialOps.forEach(op => renderer.setOp(op));

    rendererRef.current = renderer;

    // Listen for sync updates
    const syncHandler = () => {
      const state = ttsSync.getState();
      setSyncState({
        playedTokenIndex: state.playedTokenIndex,
        pendingOpsCount: 0, // Would come from blackboard service
        nextOpTokenIndex: null,
      });
      onSyncChange?.(state);
    };

    // Listen for token playback
    // In a real implementation, this would come from the TTS player
    const unsubscribe = ttsSync.onTokenPlayed?.(syncHandler);

    return () => {
      unsubscribe?.();
    };
  }, [ttsSync, initialOps]);

  // Handle token playback from TTS
  const handleTokenPlayed = useCallback((tokenIndex: number) => {
    rendererRef.current?.onTokenPlayed(tokenIndex);
  }, []);

  // Add operation from streaming
  const addOperation = useCallback((op: BlackboardOperation) => {
    rendererRef.current?.setOp(op);
  }, []);

  // Remove operation
  const removeOperation = useCallback((opId: string) => {
    rendererRef.current?.removeOp(opId);
  }, []);

  // Clear all operations
  const clearOperations = useCallback(() => {
    rendererRef.current?.clear();
  }, []);

  // Handle canvas resize
  const handleResize = useCallback(() => {
    rendererRef.current?.resize();
  }, []);

  useEffect(() => {
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [handleResize]);

  return (
    <div className={`relative ${className}`} style={style}>
      <canvas
        ref={canvasRef}
        className="w-full h-full block"
        style={{
          backgroundColor: "#1a3d2e",
          ...style,
        }}
      />
      {/* Sync indicator */}
      <div className="absolute bottom-2 right-2 flex items-center gap-2 px-3 py-1 rounded bg-black/50 text-xs text-white/80">
        <span className="flex items-center gap-1">
          <span className={`w-2 h-2 rounded-full ${
            syncState.playedTokenIndex > 0 ? "bg-green-400" : "bg-gray-500"
          }`}></span>
          <span>Sync: {syncState.playedTokenIndex}</span>
        </span>
        {syncState.nextOpTokenIndex !== null && (
          <span className="text-amber-300">
            Next op at: {syncState.nextOpTokenIndex}
          </span>
        )}
      </div>

      {/* Debug controls (development only) */}
      {process.env.NODE_ENV === "development" && (
        <div className="absolute top-2 left-2 flex gap-2">
          <button
            onClick={() => rendererRef.current?.clear()}
            className="px-2 py-1 bg-red-500/80 text-white text-xs rounded hover:bg-red-500"
          >
            Clear Board
          </button>
          <button
            onClick={() => console.log("Sync state:", ttsSync.getState())}
            className="px-2 py-1 bg-blue-500/80 text-white text-xs rounded hover:bg-blue-500"
          >
            Log Sync
          </button>
        </div>
      )}
    </div>
  );
}

// Re-export types for convenience
export type { BlackboardOperation } from "../../../backend/src/services/blackboard/streamingBlackboard";

/**
 * Hook for managing streaming blackboard operations
 */
export function useStreamingBlackboard(ttsSync: TtsBlackboardSync) {
  const [operations, setOperations] = useState<BlackboardOperation[]>([]);
  const [syncState, setSyncState] = useState({
    playedTokenIndex: 0,
    pendingOpsCount: 0,
  });

  const addOperation = useCallback((op: BlackboardOperation) => {
    setOperations(prev => [...prev, op]);
  }, []);

  const removeOperation = useCallback((opId: string) => {
    setOperations(prev => prev.filter(op => op.id !== opId));
  }, []);

  const clearOperations = useCallback(() => {
    setOperations([]);
  }, []);

  const updateSyncState = useCallback(() => {
    const state = ttsSync.getState();
    setSyncState({
      playedTokenIndex: state.playedTokenIndex,
      pendingOpsCount: 0, // Would come from blackboard service
    });
  }, [ttsSync]);

  return {
    operations,
    syncState,
    addOperation,
    removeOperation,
    clearOperations,
    updateSyncState,
  };
}

// Import types needed
import type { BlackboardOperation } from "../../../backend/src/services/blackboard/streamingBlackboard";