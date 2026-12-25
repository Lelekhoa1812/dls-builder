import type { BuilderController } from "@/lib/chat/client-tools";
import { pendingRun } from "@/lib/chat/resumable";

type State = { controller: BuilderController | null; busy: boolean };
let state: State = { controller: null, busy: false };
const server: State = state;
const listeners = new Set<() => void>();
const set = (next: Partial<State>) => {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
};

/** What the builder page and the assistant above it share. The last builder's controller is kept after the page is left. */
export const assistant = {
  get: () => state,
  getServer: () => server,
  subscribe: (l: () => void) => {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  register: (controller: BuilderController) => set({ controller }),
  setBusy: (busy: boolean) => {
    if (busy !== state.busy) set({ busy });
  },
  unfinished: () => !!pendingRun("squad"),
};
