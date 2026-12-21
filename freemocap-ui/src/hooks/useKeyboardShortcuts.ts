// src/hooks/useKeyboardShortcuts.ts
import {useEffect} from "react";
import {useAppDispatch} from "@/store";
import {pauseUnpauseCameras} from "@/store/slices/cameras";

/**
 * Registers global keyboard shortcuts that should be active app-wide.
 *
 *   Shift+Space   — pause / unpause camera streaming
 */
export function useKeyboardShortcuts(): void {
  const dispatch = useAppDispatch();

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent): void => {
      // Ignore keystrokes aimed at text inputs
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }

      // Shift+Space — pause / unpause camera streaming
      if (e.shiftKey && e.key === " ") {
        e.preventDefault();
        dispatch(pauseUnpauseCameras());
        return;
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [dispatch]);
}
