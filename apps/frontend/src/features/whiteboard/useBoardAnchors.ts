/**
 * Anchors a panel to a board object's live screen rectangle.
 *
 * Phase 18: environment and interactive panels are part of the teaching
 * document. They sit inside the frame their op reserved, so they scroll with the
 * board and can never float over unrelated content.
 */
import { useEffect, useState } from "react";
import type { Editor } from "tldraw";

import { getObjectScreenRect, onBoardViewChange } from "./opsBridge";

export interface BoardAnchor {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function useBoardAnchors(
  editor: Editor | null,
  objectIds: string[],
): Record<string, BoardAnchor> {
  const [rects, setRects] = useState<Record<string, BoardAnchor>>({});

  useEffect(() => {
    if (!editor || objectIds.length === 0) {
      setRects({});
      return;
    }
    const update = () => {
      const next: Record<string, BoardAnchor> = {};
      for (const objectId of objectIds) {
        const rect = getObjectScreenRect(editor, objectId);
        if (rect) next[objectId] = rect;
      }
      setRects(next);
    };
    update();
    // Camera moves (scrolling the lesson) and shape changes both matter.
    const unsubscribe = onBoardViewChange(editor, update);
    const timer = window.setInterval(update, 500);
    return () => {
      unsubscribe();
      window.clearInterval(timer);
    };
    // The object id list is compared by content, not identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, objectIds.join("|")]);

  return rects;
}
