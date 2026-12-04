import type { SheetStoreEvent } from '../sheet-binding/binding';
import { Sheet } from '@sheet-engine/react';
import { RefObject } from 'react';
import { WorkbookInstance } from '@sheet-engine/react';
import * as Y from 'yjs';
import { Cell } from '@sheet-engine/react';
import { ERROR_MESSAGES_FLAG } from './constants/shared-constants';
import { CollaborationProps } from '../sync-local/types';
import { CommentsConfig } from './types/comments';
import type { SmartContractConfig } from './types/smart-contract';
import type { ApiKeyStorage } from './utils/api-key-storage';
import type { DSheetContentChange } from './utils/content-change';

export type { DSheetContentChange } from './utils/content-change';
import type { ThemeKey } from '@sheet-engine/core/theme';
import type { DSheetContentSnapshot } from '../persistence';
import type { NavigateToSheetOptions } from './utils/navigate-to-sheet';

export type { ThemeKey } from '@sheet-engine/core/theme';

export type DSheetPermissionMode = 'view' | 'comment' | 'edit';

export type {
  CommentThread,
  CommentReply,
  CommentActionParams,
  CommentsConfig,
  CommentAnchorMove,
} from './types/comments';
export { CommentAction } from './types/comments';

export interface SheetUpdateData {
  data: Sheet[];
}

export interface EditorValues {
  sheetEditorRef: RefObject<WorkbookInstance>;
  currentDataRef: React.MutableRefObject<Sheet[] | null>;
  ydocRef: React.RefObject<Y.Doc | null>;
  openPanel: (panelId: string) => void; // NEW
  closePanel: () => void; // NEW
}

export type DSheetEditorHandle = WorkbookInstance & {
  refreshIndexedDB: () => Promise<void>;
  /**
   * Delete this sheet's IndexedDB database and rewrite it from the live
   * document (same Y.Doc, never replaced), so local edits are kept. Resolves
   * once the new store has synced. Resolves as a no-op when the editor is
   * read-only, local persistence is disabled or there is no sheet id. Rejects
   * if the rebuild fails, if the new store does not sync within 15 s, or if a
   * refresh/unmount supersedes it. Concurrent calls share one rebuild.
   *
   * A bootstrap that is still waiting on an unreadable store (the case this
   * heals) is abandoned after 3 s: the rebuild then finishes the bootstrap
   * itself, merging the published content into the document, so the editor
   * leaves "syncing" once the rebuild resolves.
   */
  rebuildLocalStore: () => Promise<void>;
  terminateSession: () => void;
  updateCollaboratorName: (name: string) => void;
  updateSessionTitle: (args: {
    encryptedTitle: string;
    documentTitle: string;
  }) => void;

  navigateToSheet: (
    sheetId: string,
    opts?: NavigateToSheetOptions,
  ) => Promise<boolean>;
  /**
   * Content fingerprint: base64 state vector + ":" + deleted count. Changes
   * on every change, deletes included; compare with === only. null until
   * y-indexeddb is attached and synced; use fingerprintFromUpdate of the
   * IndexedDB body then.
   */
  getContentFingerprint: () => string | null;
};

export interface PanelConfig {
  id: string;
  header: {
    title: string;
    subtitle?: string;
  };
  width?: string; // default: '380px'
  content: React.ReactNode;
}

export type {
  PanelId,
  BuiltInPanelType,
} from './components/sidebar/use-right-panels';

// Define the onboarding handler type
export type OnboardingHandlerType = (params: {
  row: number;
  column: number;
  sheetEditorRef: React.RefObject<WorkbookInstance | null>;
}) => { row: number; column: number };

export type DataBlockEventType =
  | 'success'
  | 'error'
  | 'api-key-required'
  | 'api-key-saved'
  | 'retry';

export interface DataBlockEvent {
  type: DataBlockEventType;
  functionName?: string;
  errorType?: string;
  apiKeyName?: string;
}

export type { ApiKeyStorage } from './utils/api-key-storage';

export interface DsheetProps {
  isNewSheet: boolean;
  setSelectedTemplate?: React.Dispatch<React.SetStateAction<string>>;
  getDocumentTitle?: (dsheetId: string) => Promise<string>;
  updateDocumentTitle?: (title: string) => void;
  isAuthorized: boolean;
  setShowFetchURLModal?: React.Dispatch<React.SetStateAction<boolean>>;
  setFetchingURLData?: (fetching: boolean) => void;
  setInputFetchURLDataBlock?: React.Dispatch<React.SetStateAction<string>>;
  renderNavbar?: (editorValues?: EditorValues) => JSX.Element;
  /** Mount the navbar slot. `renderNavbar` still runs when hidden, so host
   * side effects inside it keep working. Default true. */
  showNavbar?: boolean;
  /** Show the sheet toolbar. Default true. */
  showToolbar?: boolean;
  /** Show the formula bar. Default true. */
  showFormulaBar?: boolean;
  enableIndexeddbSync?: boolean;
  dsheetId: string;
  /** Names the local IndexedDB database and labels content snapshots
   * (default `dsheetId`). `dsheetId` stays the Yjs root key. */
  localStoreId?: string;
  /**
   * Cheap change signal for hosts that persist sheet bodies through Yjs.
   * Unlike `onChange`, this does not build a plain sheet or encode the Y.Doc.
   * In a v2 sheet, writing formula results alone is not a user edit and does
   * not call this.
   */
  onContentUpdate?: () => void;
  /**
   * Cheap change signal (Stabilize A1): `hasContent`, `userEdited` and the
   * content `fingerprint`, computed without encoding the Y.Doc. At most one
   * call per second (trailing), flushed on pagehide, beforeunload and unmount.
   * Read full state on demand with `editorStateRef.getContentSnapshot()`.
   */
  onContentChange?: (change: DSheetContentChange) => void;
  /**
   * @deprecated Encodes the whole Y.Doc and rebuilds a plain workbook per
   * call. Use `onContentChange` and read full state on demand. Called at most
   * once per second (trailing), flushed only on unload and unmount. The latest
   * `onChange` you pass is the one called, so an inline function is safe: a new
   * identity does not cancel a pending call. Unsupported for v2 sheets: the
   * sheet data it passes is empty.
   */
  onChange?: (updateData: SheetUpdateData, encodedUpdate?: string) => void;
  collaboration?: CollaborationProps;
  /** Called when local IndexedDB persistence fails. The editor and durable
   * collaboration continue using the in-memory Y.Doc, matching dDoc. Also
   * called when the first read of the local store does not finish within 15 s
   * (the editor then continues without local persistence, and
   * `rebuildLocalStore()` can recreate the store). That timeout error is a
   * `PersistenceSyncTimeoutError` (`localRowsUnread: true`): the store may hold
   * rows the live doc never loaded, so rebuilding it can drop unpublished
   * edits. Check with `isPersistenceSyncTimeoutError` before rebuilding. */
  onIndexedDbError?: (error: Error) => void;
  /** Format of new sheets: v2 through the sheet store when true. Existing sheets open by their stored format. */
  sheetStore?: boolean;
  /** Counted events from the sheet store binding, for the host's logs. */
  onSheetStoreEvent?: (event: SheetStoreEvent) => void;
  /** Idle time in ms before the sheet store's self-check runs; 30000 when not set. */
  sheetStoreSelfCheckDelayMs?: number;
  username?: string;
  portalContent?: string;
  isReadOnly?: boolean;
  /** Permission status displayed above the toolbar. When omitted, read-only
   * sheets retain the existing View/View-and-comment behavior. */
  permissionMode?: DSheetPermissionMode;
  /** Called when a read-only consumer asks to elevate to edit mode. The host
   * owns access proof, loading, errors, and the resulting mode transition. */
  onEnterEdit?: () => void;
  /** Called when an invited commenter needs to authenticate before the host can
   * recover comment capability. */
  onSignInToComment?: () => void;
  /** Lets the host toggle a recovered commenter between comment and view mode. */
  onViewerModeChange?: (mode: 'comment' | 'view') => void;
  allowSheetDownload?: boolean;
  isTemplateOpen?: boolean;
  selectedTemplate?: string;
  onboardingComplete?: boolean;
  /** When `onboardingComplete` is omitted, read `localStorage.getItem(key)==='true'` (default key `onboardingComplete`). */
  onboardingCompleteLocalStorageKey?: string;
  onboardingHandler?: OnboardingHandlerType;
  setForceSheetRender?: React.Dispatch<React.SetStateAction<number>>;
  commentsConfig?: CommentsConfig;
  toggleTemplateSidebar?: () => void;
  /** Legacy ref prop. Standard React refs are also supported. */
  sheetEditorRef?: React.Ref<DSheetEditorHandle>;
  /** Override where datablock API keys are stored (default: localStorage). */
  apiKeyStorage?: ApiKeyStorage;
  /** Optional lifecycle events for analytics / side-effects. */
  onDataBlockEvent?: (event: DataBlockEvent) => void;
  onDuneChartEmbed?: () => void;
  onSheetCountChange?: (sheetCount: number) => void;
  onCopySheetLink?: (args: { sheetId: string; sheetName: string }) => void;
  /** Fires whenever local content-sync status changes. Host apps should gate
   * collab start/resume on 'synced' — starting before local content is fully
   * synced is what let the RTC layer bind to a stale doc in the past. */
  onContentSyncStatusChange?: (
    status: 'initializing' | 'syncing' | 'synced' | 'error',
  ) => void;
  /** Fires once the first collaboration sync has been reconciled with the
   * workbook, or when that reconciliation fails. */
  onCollaborationInitializationComplete?: (result: 'ready' | 'error') => void;
  editorStateRef?: React.MutableRefObject<{
    refreshIndexedDB: () => Promise<void>;
    /** In a v2 sheet, can miss formula results still waiting to be written. */
    getContentSnapshot: () => DSheetContentSnapshot;
    mergeContent: (encodedState: string) => DSheetContentSnapshot;
  } | null>;
  /** Smart contract config: execution + UI in package; consumer owns persistence via callbacks. */
  smartContracts?: SmartContractConfig;
  enableLiveQuery?: boolean;
  liveQueryRefreshRate?: number;
  customPanels?: PanelConfig[];
  /** Active theme; drives the canvas/grid palette (chrome themes via the <html> class). */
  theme?: ThemeKey;
}
export type BaseError = {
  message: string;
  functionName?: string;
  type: (typeof ERROR_MESSAGES_FLAG)[keyof typeof ERROR_MESSAGES_FLAG];
};

export type CustomError = BaseError & {
  type: typeof ERROR_MESSAGES_FLAG.CUSTOM;
  reason: string;
};

export type InvalidParamError = BaseError & {
  type: typeof ERROR_MESSAGES_FLAG.INVALID_PARAM;
};

export type MissingKeyError = BaseError & {
  type: typeof ERROR_MESSAGES_FLAG.MISSING_KEY;
};

export type EnsResolveError = BaseError & {
  type: typeof ERROR_MESSAGES_FLAG.ENS;
};

export type InvalidApiKeyError = BaseError & {
  type: typeof ERROR_MESSAGES_FLAG.INVALID_API_KEY;
  apiKeyName?: string;
};

export type RateLimitError = BaseError & {
  type: typeof ERROR_MESSAGES_FLAG.RATE_LIMIT;
  apiKeyName?: string;
};

export type NetworkError = BaseError & {
  type: typeof ERROR_MESSAGES_FLAG.NETWORK_ERROR;
  apiKeyName?: string;
};

export type DefaultError = BaseError & {
  type: typeof ERROR_MESSAGES_FLAG.DEFAULT;
  reason: string;
};

export type ErrorMessageHandlerReturnType =
  | InvalidParamError
  | MissingKeyError
  | RateLimitError
  | NetworkError
  | EnsResolveError
  | InvalidApiKeyError
  | CustomError
  | DefaultError;
