import { createContext, useContext } from "react";
import type { Task } from "../lib/types";
import type { TabId } from "../state/appStore";
import type { MarkKind } from "./progressParts";

export interface FolioShared {
  /** Sidebar layout (≥ 900 px) rather than the phone drawer. */
  wide: boolean;
  /** Beside the phone's menu button, in the row that stays: a page's own way back goes here (null on the sidebar layout). */
  topSlot: HTMLElement | null;
  marks: Map<string, MarkKind>;
  /** Offer one action to take back from the undo bar. */
  offerUndo: (message: string, undo: () => void, settle?: () => void) => void;
  /** Delete a task outright, without an undo of its own (taking back a copy). */
  purgeTask: (task: Task) => void;
  /** The nav item for a tab, for things that fly into it. */
  navEl: (tab: TabId) => HTMLElement | null;
}

export const FolioContext = createContext<FolioShared | null>(null);

export function useFolio(): FolioShared {
  const value = useContext(FolioContext);
  if (!value) throw new Error("Folio context missing");
  return value;
}
