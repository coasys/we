//! Where the WE host keeps each contract member: by namespace, the legacy
//! store whose member of the same name implements it. A port of
//! `CONTRACT_HOMES` in `packages/app-shell/src/shared/registries/templateSurface.ts`;
//! `tests/spec.rs` holds it to `contracts.json` (every member homed exactly
//! once). The renderer's contract namespaces are thin faces over these
//! store members while its data still arrives in the old store shapes.

/// `(namespace, [(store, [member, …]), …])`.
pub type Homes = &'static [(
    &'static str,
    &'static [(&'static str, &'static [&'static str])],
)];

/// `CONTRACT_HOMES`.
pub static CONTRACT_HOMES: Homes = &[
    (
        "navigation",
        &[
            (
                "routeStore",
                &[
                    "currentPath",
                    "segments",
                    "templateSegments",
                    "params",
                    "navigate",
                    "setParam",
                    "back",
                ],
            ),
            (
                "spaceStore",
                &[
                    "spacePath",
                    "viewNav",
                    "navigateToSpace",
                    "openRecordRef",
                    "joinSpace",
                ],
            ),
        ],
    ),
    (
        "viewState",
        &[
            (
                "layoutStore",
                &[
                    "panelInstances",
                    "openTemplatePanel",
                    "closeTemplatePanel",
                    "openPanel",
                    "closePanel",
                ],
            ),
            ("shellStore", &["scrollToId"]),
            (
                "clockStore",
                &[
                    "clocks",
                    "play",
                    "pause",
                    "toggle",
                    "seek",
                    "seekProgress",
                    "setSpeed",
                    "setLoop",
                    "configure",
                ],
            ),
            ("spaceStore", &["reactionOrders", "holdReactionOrder"]),
        ],
    ),
    (
        "layout",
        &[(
            "layoutStore",
            &[
                "layoutDirty",
                "collapsedLanes",
                "toggleLane",
                "setLaneCollapsed",
                "resetTemplateLayout",
            ],
        )],
    ),
    (
        "presence",
        &[(
            "presenceStore",
            &[
                "available",
                "peers",
                "online",
                "onlineHere",
                "setAvailability",
                "setActivity",
                "clearActivity",
            ],
        )],
    ),
    (
        "identity",
        &[
            (
                "profileStore",
                &[
                    "ownProfile",
                    "ownProfileLoaded",
                    "profiles",
                    "updateOwnProfile",
                    "setOwnProfileImage",
                    "updateOwnLocation",
                ],
            ),
            ("sessionStore", &["ownDids"]),
            (
                "spaceStore",
                &["memberDids", "mutedDids", "readMarkers", "markRead"],
            ),
        ],
    ),
    (
        "spaceSettings",
        &[
            (
                "spaceStore",
                &[
                    "currentSpace",
                    "spaceDefaultTemplateId",
                    "spaceDefaultThemeId",
                    "myModuleSettings",
                    "prepareSpaceImage",
                    "setViewVisible",
                    "setModuleVisible",
                    "setMyModuleSetting",
                ],
            ),
            ("policyStore", &["canAdministerCurrentSpace", "policy"]),
        ],
    ),
    (
        "appearance",
        &[
            (
                "templateStore",
                &[
                    "switcherGroups",
                    "currentSwitcherId",
                    "templateOverrideOptions",
                    "switchTemplate",
                    "setSpaceTemplateOverride",
                    "brand",
                ],
            ),
            (
                "themeStore",
                &[
                    "builtInThemes",
                    "installedThemes",
                    "spaceThemes",
                    "themeOverrideOptions",
                    "currentThemeId",
                    "spaceThemePinned",
                    "applyTheme",
                    "clearSpaceThemePin",
                    "setSpaceThemeOverride",
                    "themeMode",
                    "setThemeMode",
                ],
            ),
        ],
    ),
    (
        "vocabulary",
        &[(
            "spaceStore",
            &[
                "taskStates",
                "offeredTaskStates",
                "involvementKinds",
                "offeredInvolvementKinds",
                "taskFlow",
                "vocabularyLoaded",
            ],
        )],
    ),
    (
        "entities",
        &[(
            "recordStore",
            &[
                "displays",
                "kinds",
                "creatable",
                "declared",
                "interpretable",
                "entitiesLoaded",
            ],
        )],
    ),
    (
        "workflows",
        &[(
            "workflowStore",
            &[
                "workflowsAvailable",
                "capabilities",
                "list",
                "listLoaded",
                "runs",
                "byRecord",
                "details",
                "active",
                "moves",
                "start",
                "move",
                "withdraw",
                "loadMoves",
                "save",
                "remove",
            ],
        )],
    ),
    ("history", &[("historyStore", &["of", "undo", "redo"])]),
    (
        "shell",
        &[
            (
                "shellStore",
                &[
                    "activeView",
                    "openView",
                    "closeView",
                    "spaceSettingsOpen",
                    "openSpaceSettings",
                    "closeSpaceSettings",
                    "openCreateSpace",
                    "openJoinSpace",
                ],
            ),
            (
                "spaceStore",
                &["spaces", "reorderSpaces", "moduleLaunchers", "launchModule"],
            ),
            ("chatStore", &["openChat"]),
            (
                "editorStore",
                &[
                    "startFork",
                    "startFresh",
                    "enterTemplateEditing",
                    "enterThemeEditing",
                ],
            ),
            ("themeStore", &["startThemeFork"]),
        ],
    ),
];

/// The store holding `namespace.member` in WE (`contractHome`).
pub fn contract_home(namespace: &str, member: &str) -> Option<&'static str> {
    CONTRACT_HOMES
        .iter()
        .find(|(ns, _)| *ns == namespace)?
        .1
        .iter()
        .find(|(_, members)| members.contains(&member))
        .map(|(store, _)| *store)
}

/// `navigation.navigate` → `routeStore.navigate`: the legacy name an
/// existing dispatcher already answers, for a contract action.
pub fn legacy_target(path: &str) -> Option<String> {
    let (ns, member) = path.split_once('.')?;
    contract_home(ns, member).map(|store| format!("{store}.{member}"))
}
