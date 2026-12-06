import {
  useSessionStore,
  type EditorPaneState,
} from "../../stores/session-store";
import { cn } from "../../lib/cn";
import { ResourceDetails } from "../resource-details/ResourceDetails";
import { EditorTabs } from "./EditorTabs";

/** One split of the editor area: a tab strip plus the active resource details. */
export function EditorPane({
  clusterId,
  pane,
  active,
  focused,
  expanded,
  showTabs = true,
  foldUp = false,
  onToggleExpanded,
}: {
  clusterId: string;
  pane: EditorPaneState;
  active: boolean;
  focused: boolean;
  expanded: boolean;
  /** Classic layout keeps the resource tabs in the top strip instead. */
  showTabs?: boolean;
  /** Classic minimizes upward into the top strip. */
  foldUp?: boolean;
  onToggleExpanded: () => void;
}) {
  const setActivePane = useSessionStore((state) => state.setActivePane);
  const activePaneId = useSessionStore(
    (state) => state.sessions[clusterId]?.editor.activePaneId,
  );

  return (
    <div
      className={cn(
        "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-theme-surface",
        focused && "ring-1 ring-inset ring-skyhook-500/25",
      )}
      onPointerDownCapture={() => {
        if (activePaneId !== pane.id) setActivePane(clusterId, pane.id);
      }}
    >
      {showTabs ? <EditorTabs clusterId={clusterId} pane={pane} /> : null}
      {pane.active ? (
        <ResourceDetails
          clusterId={clusterId}
          active={active}
          paneId={pane.id}
          refKey={pane.active}
          tab={pane.tab}
          expanded={expanded}
          foldUp={foldUp}
          onToggleExpanded={onToggleExpanded}
        />
      ) : null}
    </div>
  );
}
