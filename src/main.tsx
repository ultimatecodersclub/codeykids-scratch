import GUI, { AppStateHOC, setAppElement } from "@scratch/scratch-gui";
import { ComponentProps, useRef, useState } from "react";
import { createRoot } from "react-dom/client";

import { postToPage } from "./bridge";
import { finishFieldEditingOnRun, selectFieldOnReturn } from "./fieldEditor";
import { MenuBridge } from "./menuBridge";
import { routeTranslations } from "./translate";
import { useEditorBridge } from "./useEditorBridge";

// Minimal shape of the parts of scratch-vm this wrapper touches.
export type ScratchVM = {
  greenFlag: () => void;
  loadProject: (input: ArrayBuffer | string | object) => Promise<void>;
  // Settings for an input device, such as hiding the camera's picture.
  postIOData: (device: string, data: object) => void;
  saveProjectSb3: () => Promise<Blob>;
  // scratch-render: the callback gets the stage as a data URL at its next
  // draw.
  renderer?: {
    draw: () => void;
    requestSnapshot: (callback: (dataURL: string) => void) => void;
  };
  runtime: {
    on: (event: string, listener: () => void) => void;
    off: (event: string, listener: () => void) => void;
    // scratch-storage, which holds the GUI's bundled default project.
    storage: {
      AssetType: { Project: unknown };
      DataFormat: { JSON: unknown };
      load: (type: unknown, id: string, format: unknown) => Promise<{ data: ArrayBuffer | string } | null>;
    };
    // The stage and every sprite, clones included.
    targets: { isOriginal: boolean; variables: Record<string, { id: string; value: unknown }> }[];
  };
  stopAll: () => void;
};

// The GUI and, beside it inside the same store, the bridge that stands in
// for its menubar. AppStateHOC wraps this whole component in the provider.
const GuiWithMenu = (props: ComponentProps<typeof GUI>) => (
  <>
    <GUI {...props} />
    <MenuBridge />
  </>
);

const WrappedGui = AppStateHOC(GuiWithMenu);

const App = () => {
  const [isPlayerOnly, setIsPlayerOnly] = useState(false);
  const hasBooted = useRef(false);

  const bridge = useEditorBridge({ setIsPlayerOnly });

  const onVmInit = (vm: ScratchVM) => {
    finishFieldEditingOnRun(vm);
    bridge.onVmInit(vm);
  };

  // The GUI reports every project it brings in through its own loading
  // state: the default one at boot, and a fresh one after New. Only the
  // first is the editor being ready; announcing the second would have the
  // page load the saved project straight back over the new one.
  const onProjectLoaded = () => {
    if (hasBooted.current) return;

    hasBooted.current = true;
    postToPage({ type: "ready" });
  };

  return (
    <WrappedGui
      canEditTitle={false}
      canManageFiles
      isPlayerOnly={isPlayerOnly}
      // The menubar is the page's: its File, Edit, Settings, Tutorials and
      // Debug live in the CodeyKids bar above this frame, which also keeps
      // Scratch's logo out of a product that is only based on Scratch.
      menuBarHidden
      onProjectLoaded={onProjectLoaded}
      onVmInit={onVmInit}
      // "0" is the GUI's bundled default project (the cat). Without a project
      // id nothing loads and onProjectLoaded never fires.
      projectId="0"
    />
  );
};

routeTranslations();
selectFieldOnReturn();

const target = document.getElementById("app")!;

setAppElement(target);
createRoot(target).render(<App />);
