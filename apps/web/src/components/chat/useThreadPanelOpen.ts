import type { ScopedThreadRef } from "@t3tools/contracts";
import { useClientSettings } from "../../hooks/useSettings";
import type { ThreadPanelPresentation } from "../../rightPanelLayout";
import { selectThreadPanelOpen, useRightPanelStore } from "../../rightPanelStore";

export function useThreadPanelOpen(
  ref: ScopedThreadRef | null,
  presentation: ThreadPanelPresentation,
) {
  const defaultOpen = useClientSettings((settings) => settings.threadDetailsOpenByDefault);
  return useRightPanelStore(
    (state) =>
      ref !== null &&
      selectThreadPanelOpen(state.threadPanelVisibilityByThreadKey, ref, presentation, defaultOpen),
  );
}
