/**
 * WE's own shell surfaces, authored as templates.
 *
 * Sidebar, settings, profile, boot screen, marketplace, about — the chrome around a space, expressed
 * in the same schema language a community uses for its own pages. That is deliberate and load-bearing:
 * a deployment white-labels the boot screen by replacing a node, not by forking the shell, and the
 * schema system stays honest because WE's own UI is its heaviest consumer.
 */
export { accountSettings, removeAccountModal } from './AccountSettings.schema';
export { baseFallback } from './BaseFallback.schema';
export { bootScreen, signInAccounts, signInForm } from './BootScreen.schema';
export { consentPrompt, consentSecret } from './ConsentPrompt.schema';
export { destructivePrompt } from './DestructivePrompt.schema';
export { joinPrompt } from './JoinPrompt.schema';
export { leavePrompt } from './LeavePrompt.schema';
export { bundlePrompt } from './BundlePrompt.schema';
export { activityTemplate } from './Activity.schema';
export { messagesTemplate } from './Messages.schema';
export { PHONE_TAB_BAR, phoneTabBar } from './PhoneTabBar.schema';
export { searchTemplate } from './Search.schema';
export { installPrompt } from './InstallPrompt.schema';
export { changeHostAction } from './AccountSettingsPages';
export { creditsGate } from './CreditsGate.schema';
export { hostCredits } from './HostSettings.schema';
export { hostModeTemplate } from './HostMode.schema';
export {
  hostedUsersSection,
  hostingLocalState,
  hostingSection,
  pricesSection,
  sendSection,
  walletSection,
} from './HostingSettings.schema';
export { namePrompt } from './NamePrompt.schema';
export { landingPageTemplate } from './about';
export { marketplaceTemplate } from './marketplace';
export { CHROME_RAIL_WIDTH, chromeRail } from './ChromeRail.schema';
export { assistantHeader } from './AssistantHeader.schema';
export { weApp } from './WeApp.schema';
export { templateNameDialog, templatePicker, themeNameDialog, themePicker } from './DesignControls';
export { profileTemplate, weProfileTemplate } from './Profile.schema';
export { aiSection } from './AiSettings.schema';
export { languagesLocalState, languagesSection } from './LanguageSettings.schema';
export {
  connectedApps,
  mcpServer,
  networkLocalState,
  executorSettings,
  executorSettingsLocalState,
  executorSupport,
  peerNetwork,
  runtimeError,
  trustedAgents,
} from './RuntimeSettings.schema';
export { settingsTemplate } from './Settings.schema';
export { sidebar } from './Sidebar.schema';
export { templateEditor } from './TemplateEditor.schema';
export { createSpaceDialog } from './CreateSpaceDialog.schema.ts';
export { createSpaceModal, createSpaceModalMount } from './CreateSpaceModal.ts';
export { joinSpaceModalMount } from './JoinSpaceModal.ts';
export { modelEditorMount } from './ModelEditorModals.ts';
export { safeModeBanner } from './SafeModeBanner.schema';
export { spaceGate, spaceGateInitialize, spaceGateJoin } from './spaceGate';
export { screenSourcePrompt } from './ScreenSourcePrompt.schema.ts';
export { spaceSettingsPanel } from './spaces/SpaceSettingsPanel.schema';
export { themeSwatch } from './spaces/SpaceLookArea';
export { appSettingsPanel } from './AppSettingsPanel.schema';
export { homeTemplate } from './Home.schema';
export { settingsPages } from './Settings.schema';
export { PANEL_AREAS, spaceHubPanel, spacePanelBody } from './spaces/SpaceHub.schema';
