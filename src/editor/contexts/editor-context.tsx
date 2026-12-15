import React, {
  createContext,
  useContext,
  useRef,
  useState,
  useEffect,
  useMemo,
  useCallback,
  useLayoutEffect,
} from 'react';
import throttle from 'lodash/throttle';
import { LiveQueryData, Sheet } from '@sheet-engine/react';
import { WorkbookInstance } from '@sheet-engine/react';
import * as Y from 'yjs';
import { IndexeddbPersistence } from 'y-indexeddb';
import { fromUint8Array } from 'js-base64';

import { ySheetArrayToPlain } from '../utils/update-ydoc';
import {
  bindingMountKey,
  useSheetStore,
  type DataBlockList,
  type SheetStoreState,
} from '../hooks/use-sheet-store';
import type { SheetStoreEvent } from '../../sheet-binding/binding';
import { lockWorkbookReadOnly, watchFormatGate } from '../utils/format-gate';
import { sheetModeForFormat, type SheetMode } from '../utils/sheet-mode';
import { useSheetFormat } from '../hooks/use-sheet-format';
import { useEditorSync } from '../hooks/use-editor-sync';
import {
  getWorkbookHydrationReason,
  isLiveCollaborationSession,
  shouldRehydrateWorkbookOnReady,
} from '../hooks/collaboration-lifecycle';
import { useCelldataCompaction } from '../hooks/use-celldata-compaction';
import { useEditorData } from '../hooks/use-editor-data';
import { navigateToSheet } from '../utils/navigate-to-sheet';
import {
  createLegacyOnChangeThrottle,
  legacyStoreData,
} from '../utils/legacy-on-change';
import { flushedSnapshot } from '../utils/snapshot-flush';
import { activateSheetForLink } from '../utils/activate-sheet-for-link';
import { createActiveSheetKeeper } from '../utils/active-sheet-keeper';
import {
  updateRowIndices,
  updateColumnIndices,
} from '../utils/update-index-after-drag';
import {
  SheetUpdateData,
  DataBlockEvent,
  type DSheetEditorHandle,
} from '../types';
import type { CommentsConfig } from '../types/comments';
import { ApiKeyStorage, defaultApiKeyStorage } from '../utils/api-key-storage';
import type { OpenApiKeyModalFn } from '../utils/data-block-error-handler';
import type { SmartContractConfig } from '../types/smart-contract';
import {
  useSmartContract,
  type UseSmartContractReturn,
} from '../hooks/use-smart-contract';
import { SidebarProvider } from '../components/sidebar/sidebar-context';
import { SidebarPortalRegistryProvider } from '../components/sidebar/sidebar-portal-registry';
import type {
  CollaborationProps,
  CollabState,
  CollabUser,
} from '../../sync-local/types';
import type { Awareness } from 'y-protocols/awareness';
import type { DSheetContentSnapshot } from '../../persistence';
import { attachDSheetEditorHandle } from '../utils/editor-handle';
import type { SheetBinding } from '../../sheet-binding/binding';
import { registerStoreBinding } from '../utils/import-target';
import { isEditorLoading } from '../utils/editor-loading';
import {
  createContentChangeNotifier,
  type DSheetContentChange,
} from '../utils/content-change';
// Define the shape of the context
export interface EditorContextType {
  setIsDataLoaded: React.Dispatch<React.SetStateAction<boolean>>;
  handleOnChangePortalUpdate: () => void;
  setSelectedTemplate?: React.Dispatch<React.SetStateAction<string>>;
  setShowSmartContractModal?: React.Dispatch<React.SetStateAction<boolean>>;
  getDocumentTitle?: (dsheetId: string) => Promise<string>;
  updateDocumentTitle?: (title: string) => void;
  isAuthorized: boolean;
  /** True once the sheet's meta.format is above what this client supports. */
  formatLocked?: boolean;
  /** How the sheet runs, decided by its stored format. */
  sheetMode: SheetMode;
  /** The `sheetStore` prop: a new sheet is created as v2. */
  createAsStore: boolean;
  /** The store binding and its engine sheets, once a v2 sheet is open. */
  sheetStoreState: SheetStoreState | null;
  dataBlockCalcFunction: { [key: string]: { [key: string]: any } };
  /** In store mode, the data-block list last read from the store. */
  storeDataBlocksRef: React.MutableRefObject<DataBlockList | null>;
  setDataBlockCalcFunction: React.Dispatch<
    React.SetStateAction<{ [key: string]: { [key: string]: any } }>
  >;
  refreshIndexedDB: () => Promise<void>;
  rebuildLocalStore: () => Promise<void>;
  // Core refs
  sheetEditorRef: React.MutableRefObject<WorkbookInstance | null>;
  setSheetEditorRef: React.RefCallback<WorkbookInstance>;
  /** Call when the active sheet changes or sheets appear; lets the keeper remember or restore it. */
  notifyActiveSheetChange: () => void;
  ydocRef: React.MutableRefObject<Y.Doc | null>;
  persistenceRef: React.MutableRefObject<IndexeddbPersistence | null>;

  // Sheet data
  sheetData: Sheet[];
  setSheetData: React.Dispatch<React.SetStateAction<Sheet[]>>;
  currentDataRef: React.MutableRefObject<Sheet[]>;
  remoteUpdateRef: React.MutableRefObject<boolean>;
  /** True while a peer's structural edit waits to remount the grid. */
  structuralRemountPendingRef: React.MutableRefObject<boolean>;
  handleChange: (data: Sheet[]) => void;
  initialiseLiveQueryData: (data: Sheet[]) => void;

  // UI states
  loading: boolean;
  isDataLoaded: boolean;
  forceSheetRender: number;
  setForceSheetRender: React.Dispatch<React.SetStateAction<number>>;

  // Sync status
  syncStatus: 'initializing' | 'syncing' | 'synced' | 'error';
  /** IndexedDB, when attached, has replayed into the doc (see useEditorSync). */
  isLocalStoreSynced: () => boolean;

  // Socket.IO collaboration
  collabEnabled?: boolean;
  isLiveCollabSession: boolean;
  collabIsOwner?: boolean;
  collabState?: CollabState;
  isCollabReady?: boolean;
  isCollabSyncing?: boolean;
  hasCollabContentInitialised?: boolean;
  awareness?: Awareness | null;
  terminateSession?: () => void;
  onCollaboratorsChange?: (collaborators: CollabUser[]) => void;

  handleLiveQuery: (subsheetIndex: number, data: LiveQueryData) => void;

  apiKeyStorage: ApiKeyStorage;
  onDataBlockEvent?: (event: DataBlockEvent) => void;
  openApiKeyModal: OpenApiKeyModalFn;
  apiKeyModalState: {
    open: boolean;
    apiKeyName: string;
    onSave: (key: string) => void;
    onClose: () => void;
  } | null;
  smartContract: UseSmartContractReturn;
}

// Create the context with a default value
const EditorContext = createContext<EditorContextType | undefined>(undefined);

// Props for the provider component
interface EditorProviderProps {
  setSelectedTemplate?: React.Dispatch<React.SetStateAction<string>>;
  getDocumentTitle?: (dsheetId: string) => Promise<string>;
  updateDocumentTitle?: (title: string) => void;
  isAuthorized: boolean;
  children: React.ReactNode;
  dsheetId: string;
  localStoreId?: string;
  username?: string;
  portalContent?: string;
  enableIndexeddbSync?: boolean;
  isReadOnly?: boolean;
  onContentUpdate?: () => void;
  onContentChange?: (change: DSheetContentChange) => void;
  onChange?: (data: SheetUpdateData, encodedUpdate?: string) => void;
  collaboration?: CollaborationProps;
  externalEditorRef?: React.Ref<DSheetEditorHandle>;
  legacyEditorRef?: React.Ref<DSheetEditorHandle>;
  commentsConfig?: CommentsConfig;
  editorStateRef?: React.MutableRefObject<{
    refreshIndexedDB: () => Promise<void>;
    getContentSnapshot: () => DSheetContentSnapshot;
    mergeContent: (encodedState: string) => DSheetContentSnapshot;
    terminateSession?: () => void;
    updateCollaboratorName?: (name: string) => void;
    updateSessionTitle?: (args: {
      encryptedTitle: string;
      documentTitle: string;
    }) => void;
    rehydrateAfterCollabSync?: (reason?: string) => boolean;
  } | null>;
  enableLiveQuery?: boolean;
  liveQueryRefreshRate?: number;
  apiKeyStorage?: ApiKeyStorage;
  onDataBlockEvent?: (event: DataBlockEvent) => void;
  smartContracts?: SmartContractConfig;
  onContentSyncStatusChange?: (
    status: 'initializing' | 'syncing' | 'synced' | 'error',
  ) => void;
  onCollaborationInitializationComplete?: (result: 'ready' | 'error') => void;
  onIndexedDbError?: (error: Error) => void;
  sheetStore?: boolean;
  onSheetStoreEvent?: (event: SheetStoreEvent) => void;
  sheetStoreSelfCheckDelayMs?: number;
}

// Provider component that wraps the app
export const EditorProvider: React.FC<EditorProviderProps> = ({
  setSelectedTemplate,
  getDocumentTitle,
  updateDocumentTitle,
  children,
  dsheetId,
  localStoreId,
  username = 'Anonymous',
  portalContent = '',
  enableIndexeddbSync = true,
  isReadOnly: isReadOnlyProp = false,
  onContentUpdate,
  onContentChange,
  onChange,
  externalEditorRef,
  legacyEditorRef,
  collaboration,
  commentsConfig,
  isAuthorized,
  editorStateRef,
  enableLiveQuery,
  liveQueryRefreshRate,
  apiKeyStorage: apiKeyStorageProp,
  onDataBlockEvent,
  smartContracts,
  onContentSyncStatusChange,
  onCollaborationInitializationComplete,
  onIndexedDbError,
  sheetStore,
  onSheetStoreEvent,
  sheetStoreSelfCheckDelayMs,
}) => {
  // Comments are driven entirely by commentsConfig (the legacy
  // commentData/allowComments props were removed).
  const resolvedCommentData = commentsConfig?.commentsData;
  const resolvedAllowComments = !!commentsConfig;

  const [forceSheetRender, setForceSheetRender] = useState<number>(1);

  const forceSheetRenderRef = useRef(forceSheetRender);
  forceSheetRenderRef.current = forceSheetRender;
  const dsheetIdRef = useRef(dsheetId);
  dsheetIdRef.current = dsheetId;
  const activeSheetKeeperRef = useRef(createActiveSheetKeeper());
  const sheetEditorRef = useRef<WorkbookInstance | null>(null);
  const [dataBlockCalcFunction, setDataBlockCalcFunction] = useState<{
    [key: string]: { [key: string]: any };
  }>({});

  const apiKeyStorage = useMemo(
    () => apiKeyStorageProp ?? defaultApiKeyStorage,
    [apiKeyStorageProp],
  );

  const smartContract = useSmartContract(smartContracts);

  const [apiKeyModalState, setApiKeyModalState] = useState<{
    open: boolean;
    apiKeyName: string;
    onSave: (key: string) => void;
    onClose: () => void;
  } | null>(null);

  const openApiKeyModal = useCallback<OpenApiKeyModalFn>(
    (apiKeyName, callbacks) => {
      setApiKeyModalState({
        open: true,
        apiKeyName,
        onSave: (key: string) => {
          setApiKeyModalState(null);
          callbacks.onSave(key);
        },
        onClose: () => {
          setApiKeyModalState(null);
          callbacks.onClose();
        },
      });
    },
    [],
  );

  const updateDataBlockCalcFunctionAfterRowDrag = useCallback(
    (
      selectedSourceIndex: number[],
      selectedTargetIndex: number[],
      type: string,
      sheetId: string,
      sourceIndex: number,
      targetIndex: number,
    ) => {
      setDataBlockCalcFunction((prev) => {
        const cloneDataBlockCalcFunction = { ...prev };
        const sheetData = cloneDataBlockCalcFunction?.[sheetId];

        let result;
        if (type === 'row') {
          result = updateRowIndices(
            sheetData,
            selectedSourceIndex,
            selectedTargetIndex,
            sourceIndex,
            targetIndex,
          );
        } else {
          result = updateColumnIndices(
            sheetData,
            selectedSourceIndex,
            selectedTargetIndex,
            sourceIndex,
            targetIndex,
          );
        }

        if (result !== sheetData) {
          cloneDataBlockCalcFunction[sheetId] = result;
        }

        if (
          JSON.stringify(cloneDataBlockCalcFunction) !== JSON.stringify(prev)
        ) {
          return cloneDataBlockCalcFunction;
        }

        return prev;
      });
    },
    [],
  );

  useEffect(() => {
    // @ts-expect-error exposed for FortuneSheet drag hook
    window.updateDataBlockCalcFunctionAfterRowDrag =
      updateDataBlockCalcFunctionAfterRowDrag;
    return () => {
      // @ts-expect-error exposed for FortuneSheet drag hook
      delete window.updateDataBlockCalcFunctionAfterRowDrag;
    };
  }, [updateDataBlockCalcFunctionAfterRowDrag]);

  // SyncManager calls this after applying a remote update. The handler is
  // assigned below, once the change notifiers exist (they need ydocRef).
  const onRemoteAppliedRef = useRef<(update: Uint8Array) => void>(() => {});
  const onRemoteApplied = useCallback(
    (update: Uint8Array) => onRemoteAppliedRef.current(update),
    [],
  );

  const handleContentUpdateNotification = useMemo(
    () => throttle(() => onContentUpdate?.(), 1000),
    [onContentUpdate],
  );

  // Same-turn ydoc writes (celldata emit, then comment anchors) must encode
  // together. A leading persist in the middle of that stack publishes new
  // cells with old comment positions — viewers then show data that moved and
  // triangles that did not.
  const portalUpdateScheduledRef = useRef(false);

  const rehydrateAfterCollabSyncRef = useRef<(reason: string) => boolean>(
    () => false,
  );

  // Initialize YJS document, persistence, and optional Socket.IO collab transport
  const {
    ydocRef,
    persistenceRef,
    syncStatus,
    isContentBootstrapReady,
    refreshIndexedDB,
    rebuildLocalStore,
    getContentSnapshot: getDocSnapshot,
    getContentFingerprint,
    isLocalStoreSynced,
    getContentChange,
    mergeContent,
    collabState,
    isCollabReady,
    isCollabSyncing,
    hasCollabContentInitialised,
    awareness,
    terminateSession,
    updateTitle,
  } = useEditorSync(
    dsheetId,
    enableIndexeddbSync,
    isReadOnlyProp,
    portalContent,
    collaboration,
    onRemoteApplied,
    onIndexedDbError,
    localStoreId,
    !!sheetStore,
  );

  const sheetFormat = useSheetFormat(ydocRef.current, dsheetId);
  const sheetMode = sheetModeForFormat(sheetFormat);

  // A collaborator may upgrade the sheet to a format this client cannot write.
  // Lock the editor read-only as soon as the doc says so, on open or later.
  const [formatLocked, setFormatLocked] = useState(false);
  const isReadOnly = isReadOnlyProp || formatLocked;
  useEffect(() => {
    const ydoc = ydocRef.current;
    if (!isContentBootstrapReady || !ydoc) return undefined;
    const unwatch = watchFormatGate(ydoc, dsheetId, () => {
      lockWorkbookReadOnly(sheetEditorRef.current);
      setFormatLocked(true);
    });
    return () => {
      unwatch();
      setFormatLocked(false);
    };
  }, [isContentBootstrapReady, ydocRef, dsheetId]);

  // Set once the host notifier below exists.
  const onStoreUserEditRef = useRef<() => void>(() => {});
  const sheetStoreState = useSheetStore({
    format: sheetFormat,
    ready: isContentBootstrapReady,
    ydoc: ydocRef.current,
    dsheetId,
    readOnly: isReadOnly,
    getFingerprint: () => getContentFingerprint(),
    onEvent: onSheetStoreEvent,
    onUserEdit: () => onStoreUserEditRef.current(),
    selfCheckDelayMs: sheetStoreSelfCheckDelayMs,
  });

  // The Workbook's key names its binding; the active-sheet keeper mirrors it.
  const bindingKeyRef = useRef('');
  bindingKeyRef.current = bindingMountKey(sheetStoreState?.binding);
  /** The binding an import through the editor handle writes to; none once unmounted. */
  const liveBindingRef = useRef<SheetBinding>();
  liveBindingRef.current = sheetStoreState?.binding;
  useEffect(
    () => () => {
      liveBindingRef.current = undefined;
    },
    [],
  );
  // A snapshot includes the edits the binding has not written yet.
  const getContentSnapshot = useCallback(
    () => flushedSnapshot(liveBindingRef.current, getDocSnapshot),
    [getDocSnapshot],
  );

  // Let host apps gate collab start/resume on real sync completion.
  useEffect(() => {
    onContentSyncStatusChange?.(syncStatus);
  }, [syncStatus, onContentSyncStatusChange]);

  // Imperatively update the local collaborator's display name in awareness and
  // re-broadcast so peers see the new name (mirrors ddoc's
  // editorRef.current.updateCollaboratorName). Preserves color/isEns/cell.
  const updateCollaboratorName = useCallback(
    (name: string) => {
      if (!awareness) return;
      const local = awareness.getLocalState();
      const prevUser = (local?.user as Record<string, unknown>) || {};
      awareness.setLocalStateField('user', {
        ...prevUser,
        name,
      });
    },
    [awareness],
  );

  const updateSessionTitle = useCallback(
    (args: { encryptedTitle: string; documentTitle: string }) => {
      updateTitle(args);
    },
    [updateTitle],
  );

  // Always-fresh refs let Fortune regenerate its WorkbookInstance without
  // capturing stale collaboration methods in the composed imperative handle.
  const refreshIndexedDBRef = useRef(refreshIndexedDB);
  refreshIndexedDBRef.current = refreshIndexedDB;
  const rebuildLocalStoreRef = useRef(rebuildLocalStore);
  rebuildLocalStoreRef.current = rebuildLocalStore;
  const terminateSessionRef = useRef(terminateSession);
  terminateSessionRef.current = terminateSession;
  const updateCollaboratorNameRef = useRef(updateCollaboratorName);
  updateCollaboratorNameRef.current = updateCollaboratorName;
  const updateSessionTitleRef = useRef(updateSessionTitle);
  updateSessionTitleRef.current = updateSessionTitle;
  const getContentFingerprintRef = useRef(getContentFingerprint);
  getContentFingerprintRef.current = getContentFingerprint;

  const setSheetEditorRef = useCallback<React.RefCallback<WorkbookInstance>>(
    (workbook) => {
      sheetEditorRef.current = workbook;
      const handle = attachDSheetEditorHandle(
        workbook,
        {
          refreshIndexedDB: () => refreshIndexedDBRef.current(),
          rebuildLocalStore: () => rebuildLocalStoreRef.current(),
          terminateSession: () => terminateSessionRef.current(),
          updateCollaboratorName: (name) =>
            updateCollaboratorNameRef.current(name),
          updateSessionTitle: (args) => updateSessionTitleRef.current(args),
          navigateToSheet: (sheetId, opts) =>
            navigateToSheet(
              () => sheetEditorRef.current,
              sheetId,
              activateSheetForLink,
              opts,
            ),
          getContentFingerprint: () => getContentFingerprintRef.current(),
        },
        [externalEditorRef, legacyEditorRef],
      );
      if (handle)
        registerStoreBinding(handle, () => liveBindingRef.current ?? null);
      activeSheetKeeperRef.current.onAttach(
        workbook,
        `${dsheetIdRef.current}-${forceSheetRenderRef.current}${bindingKeyRef.current}`,
      );
    },
    [externalEditorRef, legacyEditorRef],
  );

  // The Workbook handle is stable (E3), so the ref callback above runs once per
  // mount, often before the sheets load. The Workbook's afterActivateSheet hook
  // calls this to give the keeper its record and restore turns.
  const notifyActiveSheetChange = useCallback(() => {
    activeSheetKeeperRef.current.onAttach(
      sheetEditorRef.current,
      `${dsheetIdRef.current}-${forceSheetRenderRef.current}${bindingKeyRef.current}`,
    );
  }, []);

  // The host's handler is read when the throttle fires. A host that passes an
  // inline onChange must not rebuild the throttle: that cancels its pending
  // call and the edit never reaches the host's save.
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const sheetModeRef = useRef(sheetMode);
  sheetModeRef.current = sheetMode;
  const [storeData] = useState(() =>
    legacyStoreData((message) => console.warn(message)),
  );
  const handleOnChange = useMemo(
    () =>
      createLegacyOnChangeThrottle<SheetUpdateData>(
        () => onChangeRef.current,
        () => {
          if (!ydocRef.current) return null;
          const update = fromUint8Array(Y.encodeStateAsUpdate(ydocRef.current));
          // A v2 sheet has no v1 array to build the plain snapshot from.
          if (sheetModeRef.current === 'store')
            return { data: storeData(), update };
          // Local cell edits update Yjs celldata but do not refresh currentDataRef.
          // Build the legacy plain snapshot from Yjs only for hosts that still
          // request onChange.
          let plain = currentDataRef.current;
          try {
            const sheetArray = ydocRef.current.getArray(dsheetId);
            plain = ySheetArrayToPlain(sheetArray as Y.Array<Y.Map<any>>);
            currentDataRef.current = plain;
          } catch {
            // Fall back to ref if Yjs → plain conversion fails.
          }
          return { data: { data: plain }, update };
        },
      ),
    [dsheetId],
  );

  // A1: cheap change signal, built from the live doc when it fires.
  const onContentChangeRef = useRef(onContentChange);
  onContentChangeRef.current = onContentChange;
  const contentChangeNotifier = useMemo(
    () =>
      createContentChangeNotifier(
        getContentChange,
        () => onContentChangeRef.current,
      ),
    [getContentChange],
  );

  useEffect(
    () => () => {
      handleContentUpdateNotification.cancel();
      handleOnChange.cancel();
      contentChangeNotifier.cancel();
    },
    [handleOnChange, handleContentUpdateNotification, contentChangeNotifier],
  );

  // Local writes and remote applies share these throttles.
  const flushPortalUpdate = useCallback(() => {
    handleOnChange();
    // Per-edit flush kept: it encodes nothing, and ddocs.new saves its draft
    // row from it. Only the whole-doc encode in handleOnChange is throttled.
    handleContentUpdateNotification();
    handleContentUpdateNotification.flush();
    contentChangeNotifier.notify();
  }, [handleOnChange, handleContentUpdateNotification, contentChangeNotifier]);
  onRemoteAppliedRef.current = flushPortalUpdate;

  const flushPendingChanges = useCallback(() => {
    handleOnChange.flush();
    handleContentUpdateNotification.flush();
    contentChangeNotifier.flush();
  }, [handleOnChange, handleContentUpdateNotification, contentChangeNotifier]);

  const handleOnChangePortalUpdate = useCallback(() => {
    if (portalUpdateScheduledRef.current) return;
    portalUpdateScheduledRef.current = true;
    queueMicrotask(() => {
      portalUpdateScheduledRef.current = false;
      flushPortalUpdate();
    });
  }, [flushPortalUpdate]);
  onStoreUserEditRef.current = handleOnChangePortalUpdate;

  useEffect(() => {
    window.addEventListener('beforeunload', flushPendingChanges);
    window.addEventListener('pagehide', flushPendingChanges);
    return () => {
      window.removeEventListener('beforeunload', flushPendingChanges);
      window.removeEventListener('pagehide', flushPendingChanges);
    };
  }, [flushPendingChanges]);

  // Unmount sends what is pending. A layout-effect cleanup runs before
  // useEditorSync's passive cleanup destroys the doc. Read through a ref so a
  // host passing an inline onChange does not flush on every render.
  const flushPendingChangesRef = useRef(flushPendingChanges);
  flushPendingChangesRef.current = flushPendingChanges;
  useLayoutEffect(() => () => flushPendingChangesRef.current(), []);

  // Initialize sheet data
  const {
    sheetData,
    setSheetData,
    currentDataRef,
    remoteUpdateRef,
    structuralRemountPendingRef,
    isDataLoaded,
    handleChange,
    handleLiveQuery,
    initialiseLiveQueryData,
    setIsDataLoaded,
    rehydrateWorkbookFromYdoc,
  } = useEditorData(
    ydocRef,
    dsheetId,
    sheetEditorRef,
    setForceSheetRender,
    isReadOnly,
    handleOnChangePortalUpdate,
    syncStatus,
    isContentBootstrapReady,
    resolvedCommentData,
    dataBlockCalcFunction,
    setDataBlockCalcFunction,
    enableLiveQuery,
    liveQueryRefreshRate,
    apiKeyStorage,
    openApiKeyModal,
    onDataBlockEvent,
    resolvedAllowComments,
    collaboration?.enabled === true,
    sheetMode,
  );

  // Outside v1 mode, v1 sheets read before a format change are not the sheet.
  useEffect(() => {
    if (sheetMode !== 'v1') currentDataRef.current = [];
  }, [sheetMode, currentDataRef]);

  // In store mode data blocks and live queries come from the store, and data
  // blocks are read again whenever a change can add, move or remove one.
  const initialiseLiveQueryDataRef = useRef(initialiseLiveQueryData);
  initialiseLiveQueryDataRef.current = initialiseLiveQueryData;
  const storeDataBlocksRef = useRef<DataBlockList | null>(null);
  useEffect(() => {
    if (!sheetStoreState) return undefined;
    const { binding, sheets } = sheetStoreState;
    initialiseLiveQueryDataRef.current(sheets);
    const read = () => {
      const blocks = binding.dataBlocks();
      storeDataBlocksRef.current = blocks;
      setDataBlockCalcFunction(blocks);
    };
    read();
    return binding.onDataBlocks(read);
  }, [sheetStoreState]);

  useCelldataCompaction({
    dsheetId,
    ydocRef,
    sheetEditorRef,
    currentDataRef,
    handleOnChangePortalUpdate,
    syncStatus,
    isDataLoaded,
    isReadOnly: isReadOnly || sheetMode !== 'v1',
    remoteUpdateRef,
    structuralRemountPendingRef,
    collabSyncing: isCollabSyncing,
  });

  rehydrateAfterCollabSyncRef.current = rehydrateWorkbookFromYdoc;

  // Rebuild Fortune when peer state may differ. A fresh owner with no remote
  // updates already has the authoritative workbook, so keeping that mount avoids
  // losing selection on the first local edit. Reconnects and delegated sessions
  // still rebuild from the fully merged Y.Doc.
  const hasHydratedCollabReadyRef = useRef(false);
  const initialSyncHadPeerUpdatesRef = useRef(false);
  const previousCollabStatusRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    const status = collabState?.status;
    if (status === 'syncing' && collabState.hasUnmergedPeerUpdates) {
      initialSyncHadPeerUpdatesRef.current = true;
    }
    const previous = previousCollabStatusRef.current;
    previousCollabStatusRef.current = status;
    const reason = getWorkbookHydrationReason(
      status,
      previous,
      hasHydratedCollabReadyRef.current,
    );
    if (!reason) return;
    const shouldRehydrate = shouldRehydrateWorkbookOnReady({
      reason,
      isOwner:
        collaboration?.enabled === true && collaboration.connection.isOwner,
      hasUnmergedPeerUpdates: initialSyncHadPeerUpdatesRef.current,
    });
    const initialized =
      !shouldRehydrate || rehydrateAfterCollabSyncRef.current(reason);
    if (initialized) {
      hasHydratedCollabReadyRef.current = true;
    }
    if (reason === 'initial') {
      onCollaborationInitializationComplete?.(initialized ? 'ready' : 'error');
    }
  }, [collabState, collaboration, onCollaborationInitializationComplete]);

  // Expose rehydrate on the host-owned editorStateRef for explicit recovery.
  useEffect(() => {
    if (!editorStateRef) return;
    editorStateRef.current = {
      ...editorStateRef.current,
      refreshIndexedDB,
      getContentSnapshot,
      mergeContent,
      rehydrateAfterCollabSync: (reason = 'host') =>
        rehydrateAfterCollabSyncRef.current(reason),
      terminateSession,
      updateCollaboratorName,
      updateSessionTitle,
    };
  }, [
    editorStateRef,
    getContentSnapshot,
    mergeContent,
    refreshIndexedDB,
    terminateSession,
    updateCollaboratorName,
    updateSessionTitle,
  ]);

  // Loading state is based on data loading, sync status, and data availability in read-only mode
  const hasLoadedRef = useRef(false);
  const loading = isEditorLoading({
    isDataLoaded,
    syncStatus,
    isReadOnly,
    v1SheetCount: currentDataRef.current?.length ?? 0,
    storeLoaded: !!sheetStoreState,
    hasLoaded: hasLoadedRef.current,
  });
  // Dropped data (another sheet) starts over.
  hasLoadedRef.current = !loading;

  const collabIsOwner = useMemo(() => {
    if (collaboration?.enabled !== true) return true;
    return collaboration.connection.isOwner;
  }, [collaboration]);
  const isLiveCollabSession = isLiveCollaborationSession(collaboration);

  // Create the context value
  const contextValue: EditorContextType = useMemo(() => {
    return {
      setSelectedTemplate,
      setShowSmartContractModal: smartContract.setShowSmartContractModal,
      getDocumentTitle,
      updateDocumentTitle,
      dataBlockCalcFunction,
      storeDataBlocksRef,
      setDataBlockCalcFunction,
      sheetEditorRef,
      setSheetEditorRef,
      notifyActiveSheetChange,
      ydocRef,
      persistenceRef,
      sheetData,
      setSheetData,
      currentDataRef,
      remoteUpdateRef,
      structuralRemountPendingRef,
      handleChange,
      loading,
      isDataLoaded,
      setIsDataLoaded,
      forceSheetRender,
      setForceSheetRender,
      syncStatus,
      isLocalStoreSynced,
      isAuthorized,
      refreshIndexedDB,
      rebuildLocalStore,
      handleLiveQuery,
      initialiseLiveQueryData,
      isReadOnly,
      formatLocked,
      sheetMode,
      createAsStore: !!sheetStore,
      sheetStoreState,
      handleOnChangePortalUpdate,
      // Socket.IO collab
      collabEnabled: collaboration?.enabled === true,
      isLiveCollabSession,
      collabIsOwner,
      collabState,
      isCollabReady,
      isCollabSyncing,
      hasCollabContentInitialised,
      awareness,
      terminateSession,
      onCollaboratorsChange:
        collaboration?.enabled === true
          ? collaboration.on?.onCollaboratorsChange
          : undefined,
      apiKeyStorage,
      onDataBlockEvent,
      openApiKeyModal,
      apiKeyModalState,
      smartContract,
    };
  }, [
    setIsDataLoaded,
    smartContract,
    getDocumentTitle,
    updateDocumentTitle,
    dataBlockCalcFunction,
    setDataBlockCalcFunction,
    sheetEditorRef,
    setSheetEditorRef,
    notifyActiveSheetChange,
    ydocRef,
    persistenceRef,
    sheetData,
    setSheetData,
    currentDataRef,
    remoteUpdateRef,
    structuralRemountPendingRef,
    handleChange,
    loading,
    isDataLoaded,
    forceSheetRender,
    setForceSheetRender,
    syncStatus,
    isLocalStoreSynced,
    isAuthorized,
    handleLiveQuery,
    initialiseLiveQueryData,
    isReadOnly,
    formatLocked,
    sheetMode,
    sheetStore,
    sheetStoreState,
    collaboration?.enabled,
    isLiveCollabSession,
    collabIsOwner,
    collabState,
    isCollabReady,
    isCollabSyncing,
    hasCollabContentInitialised,
    awareness,
    terminateSession,
    collaboration,
    apiKeyStorage,
    onDataBlockEvent,
    openApiKeyModal,
    apiKeyModalState,
  ]);

  return (
    <EditorContext.Provider value={contextValue}>
      <SidebarPortalRegistryProvider>
        <SidebarProvider isReadMode={isReadOnly}>{children}</SidebarProvider>
      </SidebarPortalRegistryProvider>
    </EditorContext.Provider>
  );
};

// Custom hook to use the editor context
export const useEditor = (): EditorContextType => {
  const context = useContext(EditorContext);
  if (context === undefined) {
    throw new Error('useEditor must be used within an EditorProvider');
  }
  return context;
};
