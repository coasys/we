/**
 * The shapes WE's templates are built from, as data — the WE-domain tier, plus everything portable.
 *
 * ## Two packages, one import
 *
 * The kit has always had two tiers. The portable one names no store and now lives in
 * `@we/schema-kit`, where a feature module can reach it: the kit sitting under `templates/` made
 * `modules → templates` the only way to use a shape it already had, and that is the sideways edge
 * the dependency rules forbid — so the call module copied `peopleTooltip` by hand instead.
 *
 * What stays here reads WE's own stores (`profileStore`, `runtimeStore`, `datasetStore`) or its
 * schema machinery (`$agent`). That is the tier whose real dependency is the host's store surface,
 * which no `package.json` can express — a fragment naming `identity.mutedDids` resolves to nothing
 * on a deployment without that store, silently. Keeping the two apart is how a consumer can tell
 * which fragments will work for them, and it is now a package boundary rather than a directory one.
 *
 * Everything portable is re-exported here, so a template importing `@we/template-kit` sees exactly
 * what it saw before and needs no change. A *module* should import `@we/schema-kit` directly — the
 * narrower dependency is the point, and it is the one that carries no store assumptions.
 *
 * ## What belongs in a fragment at all
 *
 * Code should own only what data *cannot express*: behaviour, focus management, accessibility
 * semantics, browser APIs, measurement. Everything above that line is arrangement, and arrangement
 * stays in a fragment — because a prop is a customisation somebody predicted, while a node tree is
 * every customisation, including the ones nobody thought of.
 *
 * The package README states this rule in full; CONVENTIONS.md carries the authoring rules
 * (extraction threshold, options-object API, the const rule) for both packages; and
 * `docs/architecture/template-fragments.md` is where all of it is going.
 */

// The portable tier, passed straight through. See `@we/schema-kit` for why it is a package.
export * from '@we/schema-kit';

// Collections — the container-shaped surfaces. All of these read `CollectionBlock.kind` and filter
// muted authors through `identity.mutedDids`, which is what keeps them on this side of the line
// despite being ordinary list arrangements otherwise.
export { channelRail } from './lists/channelRail.ts';
export type { ChannelRailOptions } from './lists/channelRail.ts';
export { collectionFeed } from './lists/collectionFeed.ts';
export type { CollectionFeedOptions } from './lists/collectionFeed.ts';
export { commentThread, descendantCount, noReplies, replyCount, resetTopLimit } from './lists/commentThread.ts';
export type { CommentThreadOptions } from './lists/commentThread.ts';
export { mediaGrid } from './lists/mediaGrid.ts';
export type { MediaGridOptions } from './lists/mediaGrid.ts';

// WE-domain — these name WE's stores or its agent machinery.
export { ANCHOR_ID, ANCHOR_PARAM, anchorBanner, anchorParent, anchorScope } from './we/anchor.ts';
export type { AnchorBannerOptions } from './we/anchor.ts';
export { landmark, landmarkNamed, LANDMARKS, LANDMARKS_LOADED, landmarksQuery } from './we/landmarks.ts';
export { MEMBERS } from './we/members.ts';
export { spaceImageChange, spaceImageRemove } from './we/spaceImage.ts';
export {
  answerButton,
  CHANGED,
  changesOf,
  SUGGESTIONS_HIDDEN,
  SUGGESTIONS_PARAM,
  suggestedChanges,
  suggestionsToggle,
  UNCONFIRMED,
  withoutHiddenSuggestions,
} from './we/suggestions.ts';
export type { SuggestedChangesOptions, SuggestionsToggleOptions } from './we/suggestions.ts';
export { HIDDEN_SHAPES, hideSuggestedShapes, SHAPES_PARAM, suggestionShapeFilter } from './we/suggestionShapes.ts';
export type { ShapeFilterOptions } from './we/suggestionShapes.ts';
export { BRAND_NAME, HOW_NAME, RECORD_TYPE_WORD, RECORD_TYPES_WORD, RECORD_WORD, RECORDS_WORD } from './we/brand.ts';
export { callSummaryCard, callSummaryLine } from './we/callSummary.ts';
export type { CallSummaryCardOptions, CallSummaryLineOptions } from './we/callSummary.ts';
export { composerCard, composerTool } from './we/composerCard.ts';
export type { ComposerCardOptions } from './we/composerCard.ts';
export { glanceCard, glanceRow, startCard } from './we/glanceCard.ts';
export type { GlanceCardOptions, GlanceRowOptions, StartCardOptions } from './we/glanceCard.ts';
export { holdThenReact, REACTION_ORDER, REACTIONS_BY_USE } from './we/reactionOrder.ts';
export { GENERATED_BY } from './we/generatedBy.ts';
export { modelMark } from './we/modelMark.ts';
export {
  boardCardFrame,
  cardFaces,
  FLOW_BOARD_LANDMARK,
  flowBoardArgs,
  moveTaskMenu,
  PENDING,
  SPACE_BOARD_ARGS,
  stateDot,
  taskBoard,
  taskBoardLoading,
  taskCard,
} from './we/taskBoard.ts';
export type {
  BoardCardFrame,
  BoardCardState,
  CardFacesLook,
  CardSelection,
  NameOrExpr,
  TaskBoardOptions,
  TaskCardOptions,
} from './we/taskBoard.ts';
export { adminSection } from './we/adminSection.ts';
export type { AdminSectionOptions } from './we/adminSection.ts';
export { agentByline, VERDICT_WORDS, verdictMark } from './we/agentByline.ts';
export type { AgentBylineOptions } from './we/agentByline.ts';
export { installedList } from './we/installedList.ts';
export type { InstalledListOptions } from './we/installedList.ts';
export { RECORD_ROUTE_PATH, recordLink } from './we/recordLink.ts';
export { profileEditor, profileFields, profilePage } from './we/profile.ts';
export { modelEditorModals } from './we/modelEditor.ts';
export {
  ADDRESS_FLOW,
  type FlowChoice,
  FLOWS_LOCALS,
  LOCAL_FLOW,
  newFlowButton,
  NEW_FLOW_TITLE,
  startFlowButton,
  workflowActions,
  workflowInUse,
  workflowModals,
  workflowPane,
  flowEditable,
  flowEditor,
  openedEdit,
  workflowsPage,
  workflowsSection,
} from './we/workflows.ts';
export { classicFlowEditor } from './we/workflowsClassic.ts';
export { WORKFLOW, WORKFLOW_LANES, WORKFLOW_MOVES } from './we/workflowView.ts';
export {
  canvasDelete,
  canvasEditing,
  canvasUndo,
  canvasUndoButtons,
  canvasUndoKey,
  CANVAS_CARDS_PER_KIND,
  CANVAS_MAX_CARDS,
  canvasSeedOptions,
  INTERPRETABLE,
  FOCUS_DIM,
  focusDim,
  focusDimWhere,
  PLACED_CARD_STYLE,
  scopeLens,
  SUGGESTION_STYLES,
} from './we/canvas.ts';
export type { CanvasEditingOptions, CanvasSeedOptions, LensScope } from './we/canvas.ts';
export {
  BY_SIGNAL,
  CANVAS_CARD,
  SIGNAL_IN_FORCE,
  TREE_BEHAVIOURS,
  TREE_CARD_STYLE,
  TREE_EDGE_RULES,
  TREE_LOCALS,
  TREE_ON,
  TREE_QUERIES,
  TREE_REFRAME,
  TREE_RELATIONS,
  TREE_SPINE_OPTIONS,
  TREE_SPINE_SELECTOR,
  TREE_VOICE_SUMMARY,
  TREE_WEIGH,
  TREE_WEIGHTS,
  treeArrange,
  treeCardStyle,
  treeLayout,
  treeStrip,
} from './we/canvasTree.ts';
export { CARD_ON_PARAM } from './we/cardOnParam.ts';
export { fieldEditor, inspectorPanel, kindIcon, kindLabel, openRecord, vocabularyEditLink } from './we/inspector.ts';
export type { InspectorPanelOptions } from './we/inspector.ts';
export {
  chooseTemplate,
  chooseTheme,
  SPACE_TEMPLATE_CHOICES,
  SPACE_THEME_CHOICES,
  templateChoice,
  themeChoice,
} from './we/designChoices.ts';
export type { Choice } from './we/designChoices.ts';
export {
  OTHER_APP_CLASS_NAMES,
  SOCIAL_DNA_LABELS,
  VOCABULARY_BUCKETS,
  VOCABULARY_OPENS,
  vocabularyMap,
} from './we/vocabularyMap.ts';
export type { VocabularyMapOptions } from './we/vocabularyMap.ts';
export { dnaAppFilter, dnaMap, dnaSeedOptions, fromApp, inApp } from './we/dnaMap.ts';
export type { DnaMapOptions } from './we/dnaMap.ts';
export {
  askWhatGoesHere,
  BACK_TO_CHOOSER,
  CARD_LOCALS,
  connectNew,
  newNoteModal,
  newThingChooser,
} from './we/canvasCards.ts';
export {
  chosenMark,
  KIND_CARD_RULES,
  KIND_STYLES_QUERY,
  kindCardFill,
  kindChosen,
  kindColour,
  kindDisc,
  kindGlyph,
  withKindStyles,
} from './we/kindColour.ts';
export {
  contentAll,
  contentKindLabel,
  contentKindOf,
  contentLevels,
  contentMeta,
  contentQueries,
  contentRoots,
  contentRow,
  contentTitle,
  contentUnder,
} from './we/contentTree.ts';
export type { ContentTreeOptions } from './we/contentTree.ts';
export type { ProfilePageOptions } from './we/profile.ts';
export { marketplaceList } from './we/marketplaceList.ts';
export type { MarketplaceListOptions } from './we/marketplaceList.ts';
export { groupedToggle, peopleFilter } from './we/peopleFilter.ts';
export type { PeopleFilterOptions } from './we/peopleFilter.ts';
export { peopleAtPath } from './we/peopleAtPath.ts';
export { peopleRow } from './we/peopleRow.ts';
export {
  accountFace,
  accountMenu,
  GUEST_LOGOUT_FLAG,
  guestLogoutQuestion,
  logOutOrAskGuest,
  railAccount,
  railAddSpace,
} from './we/accountRail.ts';
export { weRailAccount, weRailAddSpace, weRailGroup, weRailItem } from './we/weRail.ts';
export type { WeRailGroupOptions, WeRailItemOptions } from './we/weRail.ts';
export { spaceFace, spaceFaceEdit } from './we/spaceFace.ts';
export type { SpaceFaceOptions } from './we/spaceFace.ts';
export type { RailAccountOptions } from './we/accountRail.ts';
export {
  HOST_MODES,
  HOST_RAIL_PAGES,
  hostModeMarker,
  hostRailFooter,
  hostRailPages,
  HOSTING,
  HOSTING_FREE,
  unlessHosting,
} from './we/hostRail.ts';
export type { HostRailOptions } from './we/hostRail.ts';
export { typePicker, typePickerLists } from './we/typePicker.ts';
export type { TypePickerOptions } from './we/typePicker.ts';
export {
  DEFAULT_SIGNAL_TYPE,
  HAS_OFFERED_SIGNAL_TYPES,
  LIKE_COUNT_TYPE,
  OFFERED_SIGNAL_TYPES,
} from './we/signalTypes.ts';
export { giveSignal, signalDisplay } from './we/signalDisplay.ts';
export {
  evidenceModal,
  type EvidenceModalOptions,
  stepRequirementFields,
  type StepRequirementOptions,
} from './we/stepRequirements.ts';
export type { SignalDisplayOptions } from './we/signalDisplay.ts';
export { createSignalTypeModal, newSignalTypeButton } from './we/signalTypeForm.ts';
export type { CreateSignalTypeModalOptions } from './we/signalTypeForm.ts';
export { discussionSection } from './we/discussion.ts';
export { deletePost, MAY_DELETE_ANY_POST, postParts } from './we/posts.ts';
export type { DiscussionSectionOptions } from './we/discussion.ts';
export {
  fillForSemantic,
  iconForSemantic,
  STATE_FILLS,
  STATE_ICONS,
  stateFill,
  stateFillFor,
  stateIcon,
  stateIconFor,
} from './we/taskStates.ts';
export type { PeopleAtPathOptions } from './we/peopleAtPath.ts';
export type { PeopleRowOptions } from './we/peopleRow.ts';
export { linkedRecords } from './we/linkedRecords.ts';
export type { LinkedRecordsOptions } from './we/linkedRecords.ts';
export { cancelRecordForm, heldRecordForm, openRecordForm, recordFormLocals } from './we/heldRecordForm.ts';
export type { HeldRecordFormOptions, RecordFormTarget } from './we/heldRecordForm.ts';
export { signInStepLocals, signInSteps, type SignInStepsOptions } from './we/signInSteps.ts';
export { viewSwitcher } from './we/viewSwitcher.ts';
export { addViewSheet } from './we/addViewSheet.ts';
export { openLibrary } from './we/openLibrary.ts';
export { PAINT_ROOM, PAINT_ROOM_OUTSET } from './we/paintRoom.ts';
export type { AddViewSheetOptions } from './we/addViewSheet.ts';
export {
  COVER_CARD_COMPACT_PICTURE,
  COVER_CARD_COMPACT_RING,
  COVER_CARD_PICTURE,
  COVER_CARD_RING,
  coverCard,
} from './we/coverCard.ts';
