import React, { useCallback, useEffect, useMemo, useState } from 'react';
import cn from 'classnames';
import * as Y from 'yjs';
import { DEFAULT_SHEET_DATA } from './constants/shared-constants';
import { useFortuneDocumentStyle } from './hooks/use-document-style';
import {
  type DSheetEditorHandle,
  DsheetProps,
  EditorValues,
  OnboardingHandlerType,
} from './types';
import SkeletonLoader from './components/skeleton-loader';
import { debugLog, debugWarn } from './utils/debug-log';
import { EditorProvider, useEditor } from './contexts/editor-context';
import { EditorWorkbook } from './components/editor-workbook';
import { ApiKeyModal } from './components/api-key-modal/api-key-modal';
import { useApplyTemplatesBtn } from './hooks/use-apply-templates';
import { TransitionWrapper } from './components/transition-wrapper';
import { resolvePermissionChipMode } from './components/permission-chip-model';
import '@sheet-engine/react/index.css';
import './styles/index.css';
import { useSidebar } from './components/sidebar/sidebar-context';
import { useSidebarPortalRegistryHandle } from './components/sidebar/sidebar-portal-registry';
import { EditorRightSidebar } from './components/sidebar/editor-right-sidebar';
import { PanelConfig } from './types';
import { DataVerification } from './components/sidebars/data-verification';
import { ConditionalFormat } from './components/sidebars/conditional-format';
import { NamedRanges } from './components/sidebars/named-ranges';
import { Templates } from './components/sidebars/templates';
import FunctionContent from './components/sidebars/function-content';
import { TemplatePreview, Template } from './components/sidebars/template-ui';
import { useMediaQuery } from 'usehooks-ts';
import { CommentsContent } from './components/comments/comment-sidebar';
import { setEnsResolutionUrl } from './components/comments/ens/ens-cache';
import { CommentsConfig } from './types/comments';
import {
  applyCommentAnchorMap,
  applyYdocCommentAnchors,
  getCommentAnchorsYMap,
} from './utils/comment-anchors-ydoc';
import { setCommentMarkers } from './utils/store-comments';
import { SmartContractModal } from './components/smart-contract/smart-contract-modal';
import { SmartContractListView } from './components/smart-contract/smart-contract-view-list';
import { SmartContractReadingIntro } from './components/smart-contract/smart-contract-reading-intro';
import { SmartContractReadingErrorToast } from './components/smart-contract/error-toast';
import { SMART_CONTRACT_PANEL_ID } from './utils/smart-contract/constants';
import './components/smart-contract/index.css';
import { shouldInitializeDefaultWorkbook } from './hooks/collaboration-lifecycle';
import { INIT_ORIGIN } from './utils/content-change';
import { FORMAT_LOCKED_MESSAGE, isFormatLocked } from './utils/format-gate';
import {
  initNewStoreSheet,
  isNewStoreSheetBlocked,
  NEW_SHEET_BLOCKED_MESSAGE,
} from './utils/init-store-sheet';
import { shouldRenderSheet as canRenderSheet } from './utils/sheet-mode';

// Use the types defined in types.ts
type OnboardingHandler = OnboardingHandlerType;

/**
 * EditorContent - Internal component that renders the editor content
 * Uses the context to access state and renders appropriate UI
 */
const EditorContent = ({
  setShowFetchURLModal,
  renderNavbar,
  showNavbar = true,
  showToolbar = true,
  showFormulaBar = true,
  isReadOnly: isReadOnlyProp,
  permissionMode,
  onEnterEdit,
  onSignInToComment,
  onViewerModeChange,
  allowSheetDownload,
  toggleTemplateSidebar,
  onboardingComplete,
  onboardingCompleteLocalStorageKey,
  onboardingHandler,
  isTemplateOpen,
  exportDropdownOpen,
  setExportDropdownOpen,
  dsheetId,
  commentsConfig,
  selectedTemplate,
  setFetchingURLData,
  setInputFetchURLDataBlock,
  onDuneChartEmbed,
  onSheetCountChange,
  onCopySheetLink,
  isNewSheet,
  customPanels,
  theme,
}: Pick<
  DsheetProps,
  | 'renderNavbar'
  | 'showNavbar'
  | 'showToolbar'
  | 'showFormulaBar'
  | 'isReadOnly'
  | 'permissionMode'
  | 'onEnterEdit'
  | 'onSignInToComment'
  | 'onViewerModeChange'
  | 'allowSheetDownload'
  | 'toggleTemplateSidebar'
  | 'selectedTemplate'
  | 'dsheetId'
  | 'setFetchingURLData'
  | 'setShowFetchURLModal'
  | 'setInputFetchURLDataBlock'
  | 'isNewSheet'
  | 'theme'
> & {
  commentsConfig?: CommentsConfig;
  isTemplateOpen?: boolean;
  exportDropdownOpen: boolean;
  setExportDropdownOpen: React.Dispatch<React.SetStateAction<boolean>>;
  onboardingComplete?: boolean;
  onboardingCompleteLocalStorageKey?: string;
  onboardingHandler?: OnboardingHandler;
  onDuneChartEmbed?: () => void;
  onSheetCountChange?: (sheetCount: number) => void;
  onCopySheetLink?: (args: { sheetId: string; sheetName: string }) => void;
  customPanels?: PanelConfig[];
}) => {
  const resolvedPermissionMode = resolvePermissionChipMode({
    allowComments: !commentsConfig?.disabled,
    isReadOnly: Boolean(isReadOnlyProp),
    permissionMode,
  });
  const {
    loading,
    isDataLoaded,
    syncStatus,
    isLocalStoreSynced,
    collabEnabled,
    collabState,
    sheetEditorRef,
    currentDataRef,
    ydocRef,
    setForceSheetRender,
    setDataBlockCalcFunction,
    initialiseLiveQueryData,
    setSelectedTemplate: contextSetSelectedTemplate,
    apiKeyModalState,
    isAuthorized,
    smartContract,
    formatLocked,
    sheetMode,
    createAsStore,
    sheetStoreState,
  } = useEditor();
  const isReadOnly = Boolean(isReadOnlyProp) || Boolean(formatLocked);

  const { activePanel, isOpen, openPanel, closePanel, togglePanel } =
    useSidebar();
  const sidebarPortalRegistry = useSidebarPortalRegistryHandle();

  // Stable reference so the memoized EditorWorkbook (and its toolbar) is not
  // rebuilt on every panel toggle.
  const openTemplatesPanel = useCallback(
    () => togglePanel('templates'),
    [togglePanel],
  );

  const [internalSelectedTemplate, setInternalSelectedTemplate] = useState<
    string | null
  >(null);
  const [hoveredTemplate, setHoveredTemplate] = useState<Template | null>(null);
  const [shouldHandleSuggestionFromCell, setShouldHandleSuggestionFromCell] =
    useState(0);
  const isMobile = useMediaQuery('(max-width: 840px)', { defaultValue: false });

  const [commentAnchorsVersion, setCommentAnchorsVersion] = useState(0);
  const storeBinding = sheetStoreState?.binding;
  useEffect(() => {
    const bump = () => setCommentAnchorsVersion((v) => v + 1);
    if (storeBinding) {
      bump();
      return storeBinding.onAnchors(bump);
    }
    const ydoc = ydocRef.current;
    if (!ydoc || !dsheetId) return undefined;
    const map = getCommentAnchorsYMap(ydoc, dsheetId);
    map.observe(bump);
    bump();
    return () => {
      map.unobserve(bump);
    };
  }, [dsheetId, ydocRef, syncStatus, storeBinding]);

  const anchoredCommentsData = useMemo(
    () =>
      storeBinding
        ? applyCommentAnchorMap(
            commentsConfig?.commentsData ?? {},
            storeBinding.commentKeys(),
          )
        : applyYdocCommentAnchors(
            commentsConfig?.commentsData,
            ydocRef.current,
            dsheetId || '',
          ),
    [
      commentsConfig?.commentsData,
      commentAnchorsVersion,
      dsheetId,
      ydocRef,
      storeBinding,
    ],
  );

  // Store mode: comment markers are drawn from where threads sit now, after
  // every anchor or order change and every read-back.
  const allowCommentMarkers = !!commentsConfig && !commentsConfig.disabled;
  useEffect(() => {
    if (!storeBinding) return;
    storeBinding.decorate((draft) =>
      setCommentMarkers(
        draft.luckysheetfile,
        anchoredCommentsData,
        allowCommentMarkers,
      ),
    );
  }, [
    storeBinding,
    anchoredCommentsData,
    allowCommentMarkers,
    commentAnchorsVersion,
  ]);

  const builtInPanels: PanelConfig[] = [
    ...(smartContract.enabled
      ? [
          {
            id: SMART_CONTRACT_PANEL_ID,
            header: { title: 'My smart contracts' },
            width: '380px',
            content: (
              <SmartContractListView
                userSmartContracts={smartContract.userSmartContracts}
                onDelete={smartContract.onDelete}
                handleSearch={smartContract.handleSearch}
                onOpenImportModal={() =>
                  smartContract.setShowSmartContractModal(true)
                }
                fetchContractAbi={smartContract.fetchContractAbi}
                isAuthorized={isAuthorized}
              />
            ),
          },
        ]
      : []),
    ...(commentsConfig
      ? [
          {
            id: 'comments',
            header: { title: 'Comments' },
            width: '380px',
            content: (
              <CommentsContent
                sheetEditorRef={sheetEditorRef}
                userName={commentsConfig.userName}
                commentsData={anchoredCommentsData}
                onSendComment={commentsConfig.onSendComment}
                onCommentAction={commentsConfig.onCommentAction}
                ownerAddress={commentsConfig.ownerAddress}
                currentUserAddress={commentsConfig.currentUserAddress}
                isOwner={commentsConfig.isOwner}
                disabled={commentsConfig.disabled}
                isAuthenticated={commentsConfig.isAuthenticated}
                unauthenticatedFallback={commentsConfig.unauthenticatedFallback}
              />
            ),
          },
        ]
      : []),
    {
      id: 'templates',
      header: {
        title: 'Templates',
        subtitle:
          'Start with pre-built templates. Includes smart contract analysis, real time coins price and much more for blockchain analytics',
      },
      width: '380px',
      content: (
        <Templates
          setSelectedTemplate={(slug) => setInternalSelectedTemplate(slug)}
          setHoveredTemplate={setHoveredTemplate}
        />
      ),
    },
    {
      id: 'data-verification',
      header: { title: 'Data Validation' },
      width: '380px',
      content: <DataVerification />,
    },
    {
      id: 'conditional-format',
      header: { title: 'Conditional Formatting' },
      width: '380px',
      content: <ConditionalFormat />,
    },
    {
      id: 'named-ranges',
      header: { title: 'Named ranges' },
      width: '380px',
      content: <NamedRanges />,
    },
    {
      id: 'functions',
      header: { title: 'Function' },
      width: '380px',
      content: (
        <FunctionContent
          sheetEditorRef={sheetEditorRef}
          shouldHandleSuggestionFromCell={shouldHandleSuggestionFromCell}
        />
      ),
    },
  ];

  const allPanels: PanelConfig[] = [...builtInPanels, ...(customPanels ?? [])];

  const activePanelConfig = (() => {
    const panel = allPanels.find((p) => p.id === activePanel);
    if (!panel) return null;
    return {
      id: panel.id,
      width: panel.width ?? '380px',
      header: panel.header,
      content: panel.content,
    };
  })();

  // Initialize template button functionality
  useApplyTemplatesBtn({
    selectedTemplate: internalSelectedTemplate ?? selectedTemplate,
    setSelectedTemplate: (slug: string | null) => {
      setInternalSelectedTemplate(null);
      contextSetSelectedTemplate?.(slug as any);
    },
    ydocRef,
    dsheetId,
    currentDataRef,
    setForceSheetRender,
    sheetEditorRef,
    setDataBlockCalcFunction,
    initialiseLiveQueryData,
    storeBinding,
  });

  // Apply custom styling based on dropdown and template states
  useFortuneDocumentStyle({
    exportDropdownOpen,
    isTemplateOpen,
    isReadOnly,
    loading,
  });

  useEffect(() => {
    setEnsResolutionUrl(commentsConfig?.ensResolutionUrl);
  }, [commentsConfig?.ensResolutionUrl]);

  // Create editor values to pass to the navbar

  const editorValues: EditorValues = useMemo(
    () => ({
      sheetEditorRef,
      currentDataRef,
      ydocRef,
      openPanel,
      closePanel,
    }),
    [sheetEditorRef, currentDataRef, ydocRef, openPanel, closePanel],
  );

  const navbarContent = useMemo(
    () => (renderNavbar ? renderNavbar(editorValues) : null),
    [renderNavbar, editorValues],
  );

  const shouldRenderSheet = canRenderSheet({
    mode: sheetMode,
    storeLoaded: !!sheetStoreState,
    v1SheetCount: currentDataRef.current.length,
    isNewSheet: !!isNewSheet,
    createAsStore,
  });

  // The effect below creates a new store sheet; this is when it never will.
  const newSheetBlocked =
    createAsStore &&
    !!isNewSheet &&
    !sheetStoreState &&
    !!ydocRef.current &&
    shouldInitializeDefaultWorkbook(
      syncStatus,
      collabEnabled === true,
      collabState?.status,
    ) &&
    isNewStoreSheetBlocked(ydocRef.current, dsheetId, isLocalStoreSynced());
  const errorMessage = formatLocked
    ? FORMAT_LOCKED_MESSAGE
    : newSheetBlocked
      ? NEW_SHEET_BLOCKED_MESSAGE
      : null;

  // [DSheet:Skeleton] Why the workbook is hidden behind the skeleton.
  const showSkeletonOnly = loading || !shouldRenderSheet;
  const skeletonReasons: string[] = [];
  if (!isDataLoaded) {
    skeletonReasons.push(
      collabEnabled && currentDataRef.current.length === 0
        ? 'isDataLoaded=false (Y.Doc empty, waiting for collab hydration)'
        : 'isDataLoaded=false',
    );
  }
  if (syncStatus === 'initializing' || syncStatus === 'syncing') {
    skeletonReasons.push(
      `syncStatus=${syncStatus} (portalContent merge / IndexedDB whenSynced pending)`,
    );
  }
  if (isReadOnly && !sheetStoreState && currentDataRef.current.length === 0) {
    skeletonReasons.push('readOnly with no sheet data');
  }
  if (!shouldRenderSheet) {
    skeletonReasons.push(
      'no sheet data (currentData empty) and isNewSheet=false',
    );
  }
  const skeletonReasonKey = skeletonReasons.join(' | ');
  const skeletonStateRef = React.useRef<Record<string, unknown>>({});
  skeletonStateRef.current = {
    reasons: skeletonReasons,
    isDataLoaded,
    syncStatus,
    sheetCount: currentDataRef.current.length,
    isNewSheet,
    isReadOnly,
    collabEnabled,
    collabStatus: collabState?.status,
  };
  useEffect(() => {
    if (showSkeletonOnly) {
      debugLog(
        '[DSheet:Skeleton] showing skeleton',
        dsheetId,
        skeletonStateRef.current,
      );
    } else {
      debugLog('[DSheet:Skeleton] workbook visible', dsheetId);
    }
  }, [showSkeletonOnly, skeletonReasonKey, collabState?.status, dsheetId]);
  useEffect(() => {
    if (!showSkeletonOnly) return undefined;
    const startedAt = Date.now();
    const id = window.setInterval(() => {
      debugWarn(
        `[DSheet:Skeleton] still on skeleton after ${Math.round((Date.now() - startedAt) / 1000)}s`,
        dsheetId,
        skeletonStateRef.current,
      );
    }, 5000);
    return () => window.clearInterval(id);
  }, [showSkeletonOnly, dsheetId]);

  const cellArrayToYMap = (celldata: any[] = []) => {
    const yCellMap = new Y.Map();

    celldata.forEach((cell) => {
      if (
        cell == null ||
        typeof cell.r !== 'number' ||
        typeof cell.c !== 'number'
      ) {
        return;
      }
      yCellMap.set(`${cell.r}_${cell.c}`, cell);
    });

    return yCellMap;
  };

  const plainSheetToYMap = (sheet: any, index = 0) => {
    const ySheet = new Y.Map();

    ySheet.set('id', sheet.id ?? crypto.randomUUID());
    ySheet.set('name', sheet.name ?? `Sheet${index + 1}`);
    ySheet.set('order', sheet.order ?? index);
    ySheet.set('row', sheet.row ?? 500);
    ySheet.set('column', sheet.column ?? 36);
    ySheet.set('status', sheet.status ?? (index === 0 ? 1 : 0));
    ySheet.set('config', sheet.config ?? {});
    ySheet.set('celldata', cellArrayToYMap(sheet.celldata ?? []));
    ySheet.set('calcChain', cellArrayToYMap(sheet.calcChain ?? []));
    ySheet.set('dataBlockCalcFunction', sheet.dataBlockCalcFunction ?? {});
    const yDataBlockList = new Y.Map();
    ySheet.set('dataBlockCalcFunction', yDataBlockList);
    const yLiveQueryList = new Y.Map();
    ySheet.set('liveQueryList', yLiveQueryList);
    const dataVerification = new Y.Map();
    ySheet.set('dataVerification', dataVerification);
    const conditionRules = new Y.Map();
    ySheet.set('conditionRules', conditionRules);
    const luckysheet_conditionformat_save = new Y.Array();
    ySheet.set(
      'luckysheet_conditionformat_save',
      luckysheet_conditionformat_save,
    );
    return ySheet;
  };

  useEffect(() => {
    if (!isNewSheet || !ydocRef.current || !dsheetId) return;

    // An empty collaborative Y.Doc only means "brand new" after the durable
    // room has hydrated. This avoids racing a default sheet into an existing
    // room while still allowing a genuinely empty room to become editable.
    if (
      !shouldInitializeDefaultWorkbook(
        syncStatus,
        collabEnabled === true,
        collabState?.status,
      )
    ) {
      return;
    }

    if (createAsStore) {
      initNewStoreSheet(ydocRef.current, dsheetId, isLocalStoreSynced());
      return;
    }
    if (isFormatLocked(ydocRef.current, dsheetId)) return;
    ydocRef.current.transact(() => {
      const sheetArray = ydocRef.current?.getArray(dsheetId);
      //@ts-ignore
      const sData: any = [];
      if (sheetArray?.toArray().length === 0 && ydocRef.current) {
        DEFAULT_SHEET_DATA.forEach((sheet, index) => {
          const id = crypto.randomUUID();
          sheet = {
            ...sheet,
            id,
          };
          sheetArray?.insert(0, [plainSheetToYMap(sheet, index)]);
          sData.push(sheet);
        });
        //@ts-ignore
        currentDataRef.current = sData;
      }
      // Seed content, not a user edit (A1 userEdited).
    }, INIT_ORIGIN);
  }, [
    isNewSheet,
    syncStatus,
    collabEnabled,
    collabState?.status,
    dsheetId,
    ydocRef,
    currentDataRef,
    createAsStore,
  ]);

  return (
    <div
      style={{ height: 'calc(100vh)' }}
      className={cn('dsheet-editor', isReadOnly && 'fortune-read-only')}
      data-testid="dsheet-editor"
    >
      {/* Hidden DOM triggers — FortuneCore fires these by id via element.click() */}
      <button
        id="data-verification-button"
        className="hidden"
        onClick={() => togglePanel('data-verification')}
      />
      <button
        id="conditional-format-button"
        className="hidden"
        onClick={() => openPanel('conditional-format')}
      />
      <button
        id="named-ranges-button"
        className="hidden"
        onClick={() => openPanel('named-ranges')}
      />
      <button
        id="smartcontract-button"
        className="hidden"
        onClick={() => openPanel(SMART_CONTRACT_PANEL_ID)}
      />
      <button
        id="view-smart-contract"
        className="hidden"
        onClick={() => openPanel(SMART_CONTRACT_PANEL_ID)}
      />
      <button
        id="function-button"
        className="hidden"
        onClick={() => {
          openPanel('functions');
          setShouldHandleSuggestionFromCell((p) => p + 1);
        }}
      />

      {renderNavbar && showNavbar && (
        <nav
          id="Navbar"
          className={cn(
            'dsheet-nav h-[44px] color-bg-default px-4 flex gap-2 items-center justify-between w-screen fixed left-0 top-0 border-b color-border-default z-10 transition-transform duration-300',
            {
              'translate-y-0': true,
              'translate-y-[-100%]': false,
            },
          )}
          data-testid="dsheet-navbar"
        >
          {navbarContent}
        </nav>
      )}

      <div
        className={cn(
          'dsheet-editor-main relative overflow-hidden',
          showNavbar
            ? 'h-[94dvh] md:!h-[calc(100vh-44px)] mt-[44px]'
            : 'h-[100dvh] md:!h-[100vh]',
        )}
        data-testid="dsheet-editor-main"
      >
        <TransitionWrapper show={true}>
          <SkeletonLoader isReadOnly={isReadOnly} active={showSkeletonOnly} />
        </TransitionWrapper>

        <TransitionWrapper show={!loading && shouldRenderSheet} duration={1000}>
          <EditorWorkbook
            setShowFetchURLModal={setShowFetchURLModal}
            setFetchingURLData={setFetchingURLData}
            setInputFetchURLDataBlock={setInputFetchURLDataBlock}
            commentsConfig={commentsConfig}
            isReadOnly={isReadOnly}
            allowSheetDownload={allowSheetDownload}
            toggleTemplateSidebar={openTemplatesPanel}
            onboardingComplete={onboardingComplete}
            onboardingCompleteLocalStorageKey={
              onboardingCompleteLocalStorageKey
            }
            onboardingHandler={onboardingHandler}
            exportDropdownOpen={exportDropdownOpen}
            setExportDropdownOpen={setExportDropdownOpen}
            dsheetId={dsheetId}
            onDuneChartEmbed={onDuneChartEmbed}
            onSheetCountChange={onSheetCountChange}
            onCopySheetLink={onCopySheetLink}
            sidebarActivePanel={activePanel}
            sidebarPortalRegistry={sidebarPortalRegistry}
            permissionMode={resolvedPermissionMode}
            onEnterEdit={onEnterEdit}
            onSignInToComment={onSignInToComment}
            onViewerModeChange={onViewerModeChange}
            theme={theme}
            showToolbar={showToolbar}
            showFormulaBar={showFormulaBar}
          />
        </TransitionWrapper>
      </div>

      <EditorRightSidebar
        isOpen={isOpen && activePanelConfig !== null}
        activePanelConfig={activePanelConfig}
        onClose={closePanel}
        isReadOnly={isReadOnly}
        showNavbar={showNavbar}
        showToolbar={showToolbar}
      />
      {hoveredTemplate && !isMobile && (
        <TemplatePreview template={hoveredTemplate} />
      )}

      {apiKeyModalState && (
        <ApiKeyModal
          open={apiKeyModalState.open}
          apiKeyName={apiKeyModalState.apiKeyName}
          onSave={apiKeyModalState.onSave}
          onClose={apiKeyModalState.onClose}
        />
      )}

      {errorMessage && (
        <div
          role="alert"
          className="fixed bottom-10 left-1/2 z-[9999] -translate-x-1/2 border color-border-danger color-bg-danger-light rounded-lg py-2 px-3 flex items-center gap-2"
        >
          <p className="text-helper-text-sm lg:!text-[14px] color-text-danger font-normal">
            {errorMessage}
          </p>
        </div>
      )}

      {smartContract.enabled && (
        <>
          <SmartContractModal
            showSmartContractModal={smartContract.showSmartContractModal}
            setShowSmartContractModal={smartContract.setShowSmartContractModal}
            onSaveContract={smartContract.onImportContract}
            registryMapRef={smartContract.registryMapRef}
          />
          <SmartContractReadingIntro
            isAuthorized={isAuthorized}
            onOpenPanel={openPanel}
          />
          <SmartContractReadingErrorToast
            smartContractReadingError={smartContract.smartContractReadingError}
            setSmartContractReadingError={
              smartContract.setSmartContractReadingError
            }
            openPanel={openPanel}
          />
        </>
      )}
    </div>
  );
};

/**
 * SpreadsheetEditor component that provides a collaborative spreadsheet interface
 * with various import/export capabilities and template support.
 *
 * @param props - Component properties
 * @returns The SpreadsheetEditor component
 */
const SpreadsheetEditor = React.forwardRef<DSheetEditorHandle, DsheetProps>(
  (
    {
      isReadOnly = false,
      permissionMode,
      onEnterEdit,
      onSignInToComment,
      onViewerModeChange,
      allowSheetDownload,
      renderNavbar,
      showNavbar,
      showToolbar,
      showFormulaBar,
      enableIndexeddbSync,
      dsheetId = '',
      localStoreId,
      portalContent,
      onContentUpdate,
      onContentChange,
      onChange,
      username,
      selectedTemplate,
      toggleTemplateSidebar,
      isTemplateOpen,
      onboardingComplete,
      onboardingCompleteLocalStorageKey,
      onboardingHandler,
      commentsConfig,
      setFetchingURLData,
      setShowFetchURLModal,
      setInputFetchURLDataBlock,
      sheetEditorRef: externalSheetEditorRef,
      onDuneChartEmbed,
      onSheetCountChange,
      onCopySheetLink,
      isAuthorized,
      getDocumentTitle,
      updateDocumentTitle,
      editorStateRef,
      setSelectedTemplate,
      isNewSheet,
      liveQueryRefreshRate,
      enableLiveQuery,
      collaboration,
      customPanels,
      apiKeyStorage,
      onDataBlockEvent,
      smartContracts,
      theme,
      onContentSyncStatusChange,
      onCollaborationInitializationComplete,
      onIndexedDbError,
      sheetStore,
      onSheetStoreEvent,
      sheetStoreSelfCheckDelayMs,
    }: DsheetProps,
    forwardedEditorRef,
  ): JSX.Element => {
    const [exportDropdownOpen, setExportDropdownOpen] =
      useState<boolean>(false);

    return (
      <EditorProvider
        key={
          localStoreId === undefined ? dsheetId : `${localStoreId}:${dsheetId}`
        }
        setSelectedTemplate={setSelectedTemplate}
        getDocumentTitle={getDocumentTitle}
        updateDocumentTitle={updateDocumentTitle}
        dsheetId={dsheetId}
        localStoreId={localStoreId}
        username={username}
        portalContent={portalContent}
        enableIndexeddbSync={enableIndexeddbSync}
        isReadOnly={isReadOnly}
        onContentUpdate={onContentUpdate}
        onContentChange={onContentChange}
        onChange={onChange}
        externalEditorRef={forwardedEditorRef}
        legacyEditorRef={externalSheetEditorRef}
        collaboration={collaboration}
        commentsConfig={commentsConfig}
        isAuthorized={isAuthorized}
        editorStateRef={editorStateRef}
        liveQueryRefreshRate={liveQueryRefreshRate}
        enableLiveQuery={enableLiveQuery}
        apiKeyStorage={apiKeyStorage}
        onDataBlockEvent={onDataBlockEvent}
        smartContracts={smartContracts}
        onContentSyncStatusChange={onContentSyncStatusChange}
        onCollaborationInitializationComplete={
          onCollaborationInitializationComplete
        }
        onIndexedDbError={onIndexedDbError}
        sheetStore={sheetStore}
        onSheetStoreEvent={onSheetStoreEvent}
        sheetStoreSelfCheckDelayMs={sheetStoreSelfCheckDelayMs}
      >
        <EditorContent
          commentsConfig={commentsConfig}
          renderNavbar={renderNavbar}
          showNavbar={showNavbar}
          showToolbar={showToolbar}
          showFormulaBar={showFormulaBar}
          setFetchingURLData={setFetchingURLData}
          isNewSheet={isNewSheet}
          setShowFetchURLModal={setShowFetchURLModal}
          setInputFetchURLDataBlock={setInputFetchURLDataBlock}
          isReadOnly={isReadOnly}
          permissionMode={permissionMode}
          onEnterEdit={onEnterEdit}
          onSignInToComment={onSignInToComment}
          onViewerModeChange={onViewerModeChange}
          allowSheetDownload={allowSheetDownload}
          toggleTemplateSidebar={toggleTemplateSidebar}
          onboardingComplete={onboardingComplete}
          onboardingCompleteLocalStorageKey={onboardingCompleteLocalStorageKey}
          onboardingHandler={onboardingHandler as OnboardingHandler}
          isTemplateOpen={isTemplateOpen}
          exportDropdownOpen={exportDropdownOpen}
          setExportDropdownOpen={setExportDropdownOpen}
          dsheetId={dsheetId}
          selectedTemplate={selectedTemplate}
          onDuneChartEmbed={onDuneChartEmbed}
          onSheetCountChange={onSheetCountChange}
          onCopySheetLink={onCopySheetLink}
          customPanels={customPanels}
          theme={theme}
        />
      </EditorProvider>
    );
  },
);

SpreadsheetEditor.displayName = 'SpreadsheetEditor';

export default SpreadsheetEditor;
