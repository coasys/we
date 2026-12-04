//! `UiHost` — the UI-side host contracts implemented over plain state: the
//! address (through `we-screen`'s [`Navigator`], the same one the renderer
//! draws from), what is on screen, the arrangement, presence, identity, the
//! space's settings as this person sees them, and appearance.
//!
//! It starts from a *world* (the conformance vectors' `worlds` shape: the
//! person, profiles, spaces with their records, own records, peers, modules,
//! panels) and answers every state member of the UI contracts by name with
//! a JSON value, and every action by name with JSON arguments. The records
//! it reads are the world's: there is no backend behind it. That is the
//! seam the AD4M binding will fill — the data-layer contracts are not here.
use std::collections::{BTreeMap, BTreeSet};

use indexmap::IndexMap;
use serde_json::{json, Map, Value as Json};
use we_screen::{
    template_root_depth, Changed, MemoryHistory, NavigateOptions, Navigator, ScreenSchema,
};

use crate::spec::{self, MemberKind};
use crate::time;

/// The id a host gives what it brings itself (its own template and theme,
/// its own override options). Vectors compare these as `{ "$host": true }`.
pub const HOST_PREFIX: &str = "host:";
const HOST_DEFAULT: &str = "host:default";
const FOLLOW_SPACE: &str = "host:follow-space";
const OWN_DEFAULT: &str = "host:own-default";

#[derive(Debug, Clone)]
struct Clock {
    at: Option<f64>,
    from: Option<f64>,
    to: Option<f64>,
    playing: bool,
    speed: f64,
    looping: bool,
}

impl Default for Clock {
    fn default() -> Self {
        Clock {
            at: None,
            from: None,
            to: None,
            playing: false,
            speed: 1.0,
            looping: false,
        }
    }
}

impl Clock {
    fn can_play(&self) -> bool {
        self.from.is_some() && self.to.is_some()
    }
    fn clamp(&self, at: f64) -> f64 {
        match (self.from, self.to) {
            (Some(f), Some(t)) => at.clamp(f.min(t), t.max(f)),
            _ => at,
        }
    }
    fn read(&self) -> Json {
        let progress = match (self.at, self.from, self.to) {
            (Some(at), Some(f), Some(t)) if t > f => ((at - f) / (t - f)).clamp(0.0, 1.0),
            _ => 1.0,
        };
        let atiso = self.at.map(time::iso).unwrap_or_default();
        json!({
            "at": self.at, "atIso": atiso, "atLabel": atiso,
            "from": self.from, "to": self.to, "progress": progress,
            "playing": self.playing, "speed": self.speed, "loop": self.looping,
            "canPlay": self.can_play(),
        })
    }
}

#[derive(Debug, Clone)]
struct PanelInstance {
    id: String,
    panel: String,
    inputs: Json,
    title: Option<String>,
    key: Option<String>,
}

/// What [`UiHost::invoke`] did.
#[derive(Debug, Clone, PartialEq)]
pub enum Invoked {
    /// The action ran (it may have changed nothing).
    Done,
    /// No action of a provided contract has this name.
    Unknown,
}

/// The in-memory UI host.
pub struct UiHost {
    world: Json,
    nav: Navigator,
    /// The space whose state is loaded: the last one on screen. Leaving
    /// for a page outside every space keeps it, as WE's host does.
    space: Option<String>,
    hidden_views: BTreeMap<String, BTreeSet<String>>,
    my_settings: BTreeMap<(String, String, String), Json>,
    closed_template_panels: BTreeSet<String>,
    collapsed_lanes: Vec<String>,
    instances: Vec<PanelInstance>,
    next_instance: u64,
    clocks: IndexMap<String, Clock>,
    reaction_orders: IndexMap<String, Json>,
    availability: String,
    activities: Vec<Json>,
    own_profile: Map<String, Json>,
    own_records: Vec<Json>,
    template_override: BTreeMap<String, String>,
    theme_pin: BTreeMap<String, String>,
    theme_mode: String,
}

fn s(v: &Json) -> &str {
    v.as_str().unwrap_or("")
}

impl UiHost {
    /// A host holding `world`, at `address` (the case's `history` first).
    pub fn new(world: Json, history: &[String], address: &str) -> Self {
        let start = history.first().map(String::as_str).unwrap_or(address);
        let nav = Navigator::new(ScreenSchema::default(), Box::new(MemoryHistory::new(start)));
        let me = s(&world["me"]).to_string();
        let own_profile = world["profiles"]
            .as_array()
            .and_then(|ps| ps.iter().find(|p| s(&p["did"]) == me))
            .and_then(|p| p.as_object().cloned())
            .unwrap_or_else(|| {
                let mut m = Map::new();
                m.insert("did".into(), json!(me));
                m
            });
        let own_records = world["own"].as_array().cloned().unwrap_or_default();
        let mut host = UiHost {
            world,
            nav,
            space: None,
            hidden_views: BTreeMap::new(),
            my_settings: BTreeMap::new(),
            closed_template_panels: BTreeSet::new(),
            collapsed_lanes: Vec::new(),
            instances: Vec::new(),
            next_instance: 1,
            clocks: IndexMap::new(),
            reaction_orders: IndexMap::new(),
            availability: "available".into(),
            activities: Vec::new(),
            own_profile,
            own_records,
            template_override: BTreeMap::new(),
            theme_pin: BTreeMap::new(),
            theme_mode: "system".into(),
        };
        host.track_space();
        for href in history.iter().skip(1).map(String::as_str).chain([address]) {
            host.open(href);
        }
        host
    }

    fn open(&mut self, href: &str) {
        self.nav.navigate(href, NavigateOptions::default());
        self.after_address_change();
    }

    // ---- world reads ----

    fn me(&self) -> &str {
        s(&self.world["me"])
    }

    fn spaces(&self) -> &[Json] {
        self.world["spaces"]
            .as_array()
            .map(Vec::as_slice)
            .unwrap_or(&[])
    }

    fn space_json(&self, id: &str) -> Option<&Json> {
        self.spaces().iter().find(|sp| s(&sp["id"]) == id)
    }

    fn current(&self) -> Option<&Json> {
        self.space.as_deref().and_then(|id| self.space_json(id))
    }

    fn records<'a>(
        &'a self,
        space: &'a Json,
        entity: &'a str,
    ) -> impl Iterator<Item = &'a Json> + 'a {
        space["records"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(move |r| s(&r["entity"]) == entity)
    }

    fn own<'a>(&'a self, entity: &'a str) -> impl Iterator<Item = &'a Json> + 'a {
        self.own_records
            .iter()
            .filter(move |r| s(&r["entity"]) == entity)
    }

    fn space_record(&self) -> Option<&Json> {
        let sp = self.current()?;
        self.records(sp, "Space").next()
    }

    fn space_field(&self, field: &str) -> Json {
        self.space_record()
            .and_then(|r| r["fields"].get(field).cloned())
            .or_else(|| self.entity_default("Space", field))
            .unwrap_or(Json::Null)
    }

    fn entity_default(&self, entity: &str, field: &str) -> Option<Json> {
        self.world["$entities"][entity]["properties"][field]
            .get("default")
            .cloned()
    }

    /// The vectors' `entities` (a sibling of `worlds` in the file), so a
    /// record reads back its declared defaults.
    pub fn with_entities(mut self, entities: &Json) -> Self {
        if let Some(obj) = self.world.as_object_mut() {
            obj.insert("$entities".into(), entities.clone());
        }
        self
    }

    fn profile_of(&self, did: &str) -> Option<&Json> {
        self.world["profiles"]
            .as_array()?
            .iter()
            .find(|p| s(&p["did"]) == did)
    }

    // ---- address ----

    fn in_space_id(&self) -> Option<String> {
        let segs = self.nav.segments();
        (segs.len() >= 2 && segs[0] == "space").then(|| segs[1].clone())
    }

    fn track_space(&mut self) {
        if let Some(id) = self.in_space_id() {
            if self.space_json(&id).is_some() {
                self.space = Some(id);
            }
        }
    }

    fn after_address_change(&mut self) {
        self.track_space();
    }

    fn navigate(&mut self, to: &str, query: Option<IndexMap<String, we_expr::Value>>) -> Changed {
        let base = template_root_depth(&self.nav.current_path());
        let changed = self.nav.navigate(
            to,
            NavigateOptions {
                query,
                base_depth: Some(base.max(self.nav.segments().len())),
                replace: false,
            },
        );
        self.after_address_change();
        changed
    }

    fn view_nav(&self) -> Json {
        let Some(id) = self.space.as_deref() else {
            return json!([]);
        };
        let hidden = self.hidden_views.get(id);
        let views = self.space_field("enabledViews");
        Json::Array(
            views
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Json::as_str)
                .filter(|v| !hidden.is_some_and(|h| h.contains(*v)))
                .map(|v| {
                    let mut label = v.to_string();
                    if let Some(c) = label.get_mut(0..1) {
                        c.make_ascii_uppercase();
                    }
                    json!({ "id": v, "segment": v, "label": label, "icon": "", "path": format!("./{v}") })
                })
                .collect(),
        )
    }

    // ---- presence ----

    fn display_name(p: Option<&Json>) -> String {
        let Some(p) = p else {
            return "Anonymous".into();
        };
        let full = format!("{} {}", s(&p["firstName"]), s(&p["lastName"]))
            .trim()
            .to_string();
        if !full.is_empty() {
            full
        } else if !s(&p["handle"]).is_empty() {
            s(&p["handle"]).to_string()
        } else {
            "Anonymous".into()
        }
    }

    fn shared(&self) -> bool {
        self.current().is_some_and(|sp| sp["shared"] == json!(true))
    }

    fn roster(&self) -> Vec<Json> {
        if !self.shared() {
            return vec![];
        }
        let space = self.space.clone().unwrap_or_default();
        let mut rows: Vec<Json> = self.world["peers"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|p| s(&p["focus"]["space"]) == space)
            .map(|p| {
                let did = s(&p["did"]);
                let mut row = json!({
                    "did": did,
                    "name": Self::display_name(self.profile_of(did)),
                    "tone": "success",
                    "activities": p.get("activities").cloned().unwrap_or(json!([])),
                    "availability": p["availability"],
                    "focus": { "space": space, "path": p["focus"]["path"] },
                });
                if let Some(a) = self.profile_of(did).and_then(|p| p.get("avatar")) {
                    row["avatar"] = a.clone();
                }
                row
            })
            .collect();
        let mut me = json!({
            "did": self.me(),
            "name": Self::display_name(Some(&Json::Object(self.own_profile.clone()))),
            "tone": "success",
            "activities": self.activities,
            "availability": self.availability,
            "focus": { "space": space, "path": self.nav.current_path() },
        });
        if let Some(a) = self.own_profile.get("avatar") {
            me["avatar"] = a.clone();
        }
        rows.push(me);
        rows.sort_by(|a, b| s(&a["did"]).cmp(s(&b["did"])));
        rows
    }

    // ---- identity ----

    fn profile_row(p: &Json) -> Json {
        let mut row = Map::new();
        row.insert("did".into(), p["did"].clone());
        row.insert("name".into(), json!(Self::display_name(Some(p))));
        for f in ["firstName", "lastName", "handle", "bio"] {
            row.insert(f.into(), json!(s(&p[f])));
        }
        for f in ["avatar", "coverImage", "location"] {
            if let Some(v) = p.get(f) {
                row.insert(f.into(), v.clone());
            }
        }
        Json::Object(row)
    }

    fn read_markers(&self) -> Json {
        let space = self.space.clone().unwrap_or_default();
        Json::Array(
            self.own("ReadMarker")
                .filter(|r| s(&r["fields"]["spaceUuid"]) == space)
                .map(|r| json!({ "nodeId": r["fields"]["nodeId"], "lastReadAt": r["fields"]["lastReadAt"] }))
                .collect(),
        )
    }

    // ---- space settings ----

    fn current_space(&self) -> Json {
        let Some(rec) = self.space_record() else {
            return Json::Null;
        };
        let mut out = Map::new();
        if let Some(props) = self.world["$entities"]["Space"]["properties"].as_object() {
            for (k, p) in props {
                if let Some(d) = p.get("default") {
                    out.insert(k.clone(), d.clone());
                }
            }
        }
        if let Some(fields) = rec["fields"].as_object() {
            for (k, v) in fields {
                out.insert(k.clone(), v.clone());
            }
        }
        out.insert("id".into(), rec["id"].clone());
        Json::Object(out)
    }

    fn modules(&self) -> &[Json] {
        self.world["modules"]
            .as_array()
            .map(Vec::as_slice)
            .unwrap_or(&[])
    }

    fn my_module_settings(&self) -> Json {
        let Some(space) = self.space.clone() else {
            return json!([]);
        };
        let space_settings = self.space_field("moduleSettings");
        let mut rows = vec![];
        for m in self.modules() {
            let group = s(&m["id"]);
            for st in m["settings"].as_array().into_iter().flatten() {
                let levels: Vec<&str> = st["levels"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(Json::as_str)
                    .collect();
                if !levels.contains(&"agent-in-space") {
                    continue;
                }
                let key = s(&st["key"]);
                let mine =
                    self.my_settings
                        .get(&(space.clone(), group.to_string(), key.to_string()));
                let from_space = levels
                    .contains(&"space")
                    .then(|| space_settings[group].get(key).cloned())
                    .flatten();
                let (value, source, set) = match (mine, from_space) {
                    (Some(v), _) => (v.clone(), "agent-in-space", true),
                    (None, Some(v)) => (v, "space", false),
                    (None, None) => (
                        st.get("default").cloned().unwrap_or(Json::Null),
                        "default",
                        false,
                    ),
                };
                rows.push(json!({
                    "group": group, "groupLabel": m["name"], "key": key, "label": st["label"],
                    "description": st.get("description").cloned().unwrap_or(json!("")),
                    "type": st["type"], "options": st.get("options").cloned().unwrap_or(json!([])),
                    "value": value, "source": source, "set": set, "locked": false,
                }));
            }
        }
        Json::Array(rows)
    }

    /// The space's policy as this person reads it. The policy itself is a
    /// data-layer contract (`policy`); this answers the open preset a space
    /// starts with, which is what a space with no `Policy` record holds.
    fn policy(&self) -> Json {
        if self.space.is_none() {
            return json!({ "loaded": false, "preset": null, "format": 1, "permissions": [], "frozen": false, "me": null, "roles": [], "sentences": [] });
        }
        let admin = json!([{ "role": "admin" }]);
        let mut perms = vec![json!({ "action": "*", "by": ["member"] })];
        for a in [
            "Policy.edit",
            "Role.create",
            "Role.edit",
            "Role.delete",
            "RoleGrant.create",
            "RoleGrant.edit",
            "RoleGrant.delete",
        ] {
            perms.push(json!({ "action": a, "by": admin }));
        }
        json!({
            "loaded": true, "preset": "open", "format": 1, "permissions": perms, "frozen": false,
            "me": self.me(), "roles": ["admin"],
        })
    }

    fn can_administer(&self) -> bool {
        let Some(sp) = self.current() else {
            return false;
        };
        if sp["shared"] != json!(true) {
            return true;
        }
        // Without policy records the person who holds the space administers
        // it; anything with roles needs the policy contract (TODO).
        self.records(sp, "Policy").next().is_none()
            && self.records(sp, "RoleGrant").next().is_none()
    }

    // ---- appearance ----

    fn template_rows<'a>(&self, recs: impl Iterator<Item = &'a Json>) -> Vec<Json> {
        recs.filter_map(|r| {
            let schema: Json = serde_json::from_str(s(&r["fields"]["schema"])).ok()?;
            Some(json!({
                "id": schema["id"],
                "name": r["fields"]["name"],
                "icon": r["fields"].get("icon").cloned().unwrap_or(json!("")),
                "editable": true,
            }))
        })
        .collect()
    }

    fn space_templates(&self) -> Vec<Json> {
        match self.current() {
            Some(sp) => self.template_rows(self.records(sp, "Template")),
            None => vec![],
        }
    }

    fn theme_rows<'a>(recs: impl Iterator<Item = &'a Json>) -> Vec<Json> {
        recs.map(|r| json!({ "id": r["id"], "name": r["fields"]["name"], "slug": r["fields"].get("slug").cloned().unwrap_or(json!("")) }))
            .collect()
    }

    fn space_themes(&self) -> Vec<Json> {
        match self.current() {
            Some(sp) => Self::theme_rows(self.records(sp, "Theme")),
            None => vec![],
        }
    }

    fn follows_space(&self) -> bool {
        self.world["followSpaceTemplates"] == json!(true)
            || self
                .space
                .as_ref()
                .is_some_and(|id| self.template_override.contains_key(id))
    }

    fn current_switcher_id(&self) -> String {
        let Some(id) = self.space.as_ref() else {
            return HOST_DEFAULT.into();
        };
        if let Some(o) = self.template_override.get(id) {
            if !o.starts_with(HOST_PREFIX) {
                return o.clone();
            }
            if o == OWN_DEFAULT {
                return HOST_DEFAULT.into();
            }
        }
        let d = self.space_field("defaultTemplateId");
        if self.follows_space() && !s(&d).is_empty() {
            return s(&d).to_string();
        }
        HOST_DEFAULT.into()
    }

    fn current_theme_id(&self) -> String {
        let Some(id) = self.space.as_ref() else {
            return HOST_DEFAULT.into();
        };
        if let Some(pin) = self.theme_pin.get(id) {
            return pin.clone();
        }
        let d = self.space_field("defaultThemeId");
        if self.follows_space() && !s(&d).is_empty() {
            return s(&d).to_string();
        }
        HOST_DEFAULT.into()
    }

    fn brand() -> Json {
        json!({ "active": false, "name": "WE", "mark": "", "wordmark": "", "about": "", "aboutPage": "" })
    }

    // ---- the contract surface ----

    /// Every state member of every provided contract, by path.
    pub fn state_members() -> impl Iterator<Item = &'static str> {
        spec::contracts()
            .contracts
            .iter()
            .filter(|c| spec::provides(&c.id))
            .flat_map(|c| c.members.iter())
            .filter(|m| m.kind == MemberKind::State)
            .map(|m| m.path.as_str())
    }

    /// Read a state member (`navigation.params`). `None` for a member this
    /// host does not provide.
    pub fn read(&self, path: &str) -> Option<Json> {
        let segs = self.nav.segments();
        Some(match path {
            "navigation.currentPath" => json!(self.nav.current_path()),
            "navigation.segments" => json!(segs),
            "navigation.templateSegments" => json!(self.nav.template_segments()),
            "navigation.params" => json!(self.nav.params()),
            "navigation.spacePath" => match self.in_space_id() {
                Some(id) => json!(format!("/space/{id}")),
                None => json!(""),
            },
            "navigation.viewNav" => self.view_nav(),

            "viewState.panelInstances" => Json::Array(
                self.instances
                    .iter()
                    .map(|i| {
                        let mut row = json!({ "id": i.id, "panel": i.panel, "inputs": i.inputs });
                        if let Some(t) = &i.title {
                            row["title"] = json!(t);
                        }
                        row
                    })
                    .collect(),
            ),
            "viewState.clocks" => Json::Object(
                self.clocks
                    .iter()
                    .map(|(k, c)| (k.clone(), c.read()))
                    .collect(),
            ),
            "viewState.reactionOrders" => {
                Json::Object(self.reaction_orders.clone().into_iter().collect())
            }

            "layout.layoutDirty" => {
                json!(!self.closed_template_panels.is_empty() || !self.collapsed_lanes.is_empty())
            }
            "layout.collapsedLanes" => json!(self.collapsed_lanes),

            "presence.available" => json!(self.shared()),
            "presence.peers" | "presence.online" => Json::Array(self.roster()),
            "presence.onlineHere" => {
                let here = self.nav.current_path();
                Json::Array(
                    self.roster()
                        .into_iter()
                        .filter(|r| s(&r["focus"]["path"]) == here)
                        .collect(),
                )
            }

            "identity.ownProfile" => Self::profile_row(&Json::Object(self.own_profile.clone())),
            "identity.ownProfileLoaded" => json!(true),
            "identity.profiles" => {
                let me = self.me();
                let mut rows: Vec<Json> = self.world["profiles"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .map(|p| {
                        if s(&p["did"]) == me {
                            Self::profile_row(&Json::Object(self.own_profile.clone()))
                        } else {
                            Self::profile_row(p)
                        }
                    })
                    .collect();
                rows.sort_by(|a, b| s(&a["did"]).cmp(s(&b["did"])));
                Json::Array(rows)
            }
            "identity.memberDids" => match self.current() {
                Some(sp) => {
                    let mut dids = vec![json!(self.me())];
                    dids.extend(sp["members"].as_array().cloned().unwrap_or_default());
                    Json::Array(dids)
                }
                None => json!([]),
            },
            "identity.ownDids" => json!([self.me()]),
            "identity.mutedDids" => Json::Array(
                self.own("MutedAgent")
                    .map(|r| r["fields"]["did"].clone())
                    .collect(),
            ),
            "identity.readMarkers" => self.read_markers(),

            "spaceSettings.currentSpace" => self.current_space(),
            "spaceSettings.canAdministerCurrentSpace" => json!(self.can_administer()),
            "spaceSettings.spaceDefaultTemplateId" => {
                json!(self
                    .space
                    .as_ref()
                    .map(|_| s(&self.space_field("defaultTemplateId")).to_string())
                    .unwrap_or_default())
            }
            "spaceSettings.spaceDefaultThemeId" => {
                json!(self
                    .space
                    .as_ref()
                    .map(|_| s(&self.space_field("defaultThemeId")).to_string())
                    .unwrap_or_default())
            }
            "spaceSettings.myModuleSettings" => self.my_module_settings(),
            "spaceSettings.policy" => self.policy(),

            "appearance.switcherGroups" => json!([
                { "label": "This space", "items": self.space_templates() },
                { "label": "Yours", "items": self.template_rows(self.own("Template")) },
                { "label": "Built in", "items": [] },
            ]),
            "appearance.currentSwitcherId" => json!(self.current_switcher_id()),
            "appearance.templateOverrideOptions" => {
                if self.space.is_none() {
                    return Some(json!([]));
                }
                let mut opts = vec![
                    json!({ "label": "Follow the space", "value": FOLLOW_SPACE }),
                    json!({ "label": "My default", "value": OWN_DEFAULT }),
                ];
                opts.extend(
                    self.space_templates()
                        .into_iter()
                        .map(|t| json!({ "label": t["name"], "value": t["id"] })),
                );
                Json::Array(opts)
            }
            "appearance.builtInThemes" => json!([]),
            "appearance.installedThemes" => Json::Array(Self::theme_rows(self.own("Theme"))),
            "appearance.spaceThemes" => Json::Array(self.space_themes()),
            "appearance.themeOverrideOptions" => {
                let mut opts = vec![
                    json!({ "label": "Follow the space", "value": FOLLOW_SPACE }),
                    json!({ "label": "My default", "value": OWN_DEFAULT }),
                ];
                for t in Self::theme_rows(self.own("Theme"))
                    .into_iter()
                    .chain(self.space_themes())
                {
                    opts.push(json!({ "label": t["name"], "value": t["id"] }));
                }
                Json::Array(opts)
            }
            "appearance.currentThemeId" => json!(self.current_theme_id()),
            "appearance.spaceThemePinned" => {
                json!(self
                    .space
                    .as_ref()
                    .is_some_and(|id| self.theme_pin.contains_key(id)))
            }
            "appearance.brand" => Self::brand(),
            "appearance.themeMode" => json!(self.theme_mode),
            _ => return None,
        })
    }

    /// Call an action with its arguments, already decoded.
    pub fn invoke(&mut self, path: &str, args: &[Json]) -> Invoked {
        let a = |i: usize| args.get(i).cloned().unwrap_or(Json::Null);
        let text = |i: usize| s(&a(i)).to_string();
        match path {
            "navigation.navigate" => {
                let query = a(1)["query"].as_object().map(|q| {
                    q.iter()
                        .map(|(k, v)| (k.clone(), we_screen::plain_value(v)))
                        .collect::<IndexMap<_, _>>()
                });
                if self.navigate(&text(0), query).changed() {
                    self.reaction_orders.clear();
                }
            }
            "navigation.setParam" => {
                let value = match a(1) {
                    Json::Null => None,
                    Json::String(v) => Some(v),
                    v => Some(v.to_string()),
                };
                let push = a(2)["push"].as_bool().unwrap_or(false);
                if self
                    .nav
                    .set_param(&text(0), value.as_deref(), push)
                    .changed()
                {
                    self.reaction_orders.clear();
                }
            }
            "navigation.back" => {
                if self.nav.back().changed() {
                    self.reaction_orders.clear();
                }
                self.after_address_change();
            }
            "navigation.navigateToSpace" => {
                let mut to = format!("/space/{}", text(0));
                if let Some(view) = a(1).as_str() {
                    to.push('/');
                    to.push_str(view);
                }
                self.invoke("navigation.navigate", &[json!(to)]);
            }
            "navigation.openRecordRef" => {
                let r = text(0);
                if let Some(rest) = r.strip_prefix("we:n:") {
                    let mut parts = rest.splitn(3, '/');
                    let space = parts.next().unwrap_or_default();
                    match (parts.next(), parts.next()) {
                        (Some(entity), Some(id)) => {
                            self.invoke(
                                "navigation.navigate",
                                &[
                                    json!(format!("/space/{space}/record/{entity}")),
                                    json!({ "query": { "id": id } }),
                                ],
                            );
                        }
                        _ => {
                            self.invoke("navigation.navigate", &[json!(format!("/space/{space}"))]);
                        }
                    }
                }
                // A person (`we:agent/…`) opens their profile, which this
                // host draws without moving the address.
            }
            "navigation.joinSpace" => {
                if self.world["prompts"] == json!("accept") {
                    let link = text(0);
                    let id = link.rsplit('/').next().unwrap_or_default().to_string();
                    if self.space_json(&id).is_some() {
                        self.invoke("navigation.navigateToSpace", &[json!(id)]);
                    }
                }
            }

            "viewState.openTemplatePanel" => {
                self.closed_template_panels.remove(&text(0));
            }
            "viewState.closeTemplatePanel" => {
                let id = text(0);
                let declared = self.world["panels"]
                    .as_array()
                    .is_some_and(|ps| ps.iter().any(|p| s(&p["id"]) == id));
                if declared {
                    self.closed_template_panels.insert(id);
                }
            }
            "viewState.openPanel" => {
                let panel = text(0);
                let inputs = if a(1).is_object() { a(1) } else { json!({}) };
                let key = a(2)["key"].as_str().map(str::to_string);
                let title = a(2)["title"].as_str().map(str::to_string);
                let same = self.instances.iter().position(|i| {
                    i.panel == panel
                        && if key.is_some() {
                            i.key == key
                        } else {
                            i.inputs == inputs
                        }
                });
                match same {
                    Some(pos) => {
                        // Brought forward.
                        let inst = self.instances.remove(pos);
                        self.instances.push(inst);
                    }
                    None => {
                        let id = format!("{panel}#{}", self.next_instance);
                        self.next_instance += 1;
                        self.instances.push(PanelInstance {
                            id,
                            panel,
                            inputs,
                            title,
                            key,
                        });
                    }
                }
            }
            "viewState.closePanel" => {
                let id = text(0);
                self.instances.retain(|i| i.id != id);
            }
            "viewState.scrollToId" => {}
            "viewState.play"
            | "viewState.pause"
            | "viewState.toggle"
            | "viewState.seek"
            | "viewState.seekProgress"
            | "viewState.setSpeed"
            | "viewState.setLoop"
            | "viewState.configure" => {
                let clock = self.clocks.entry(text(0)).or_default();
                let num = |v: &Json| v.as_f64();
                match path {
                    "viewState.play" => play(clock),
                    "viewState.pause" => clock.playing = false,
                    "viewState.toggle" => {
                        if clock.playing {
                            clock.playing = false
                        } else {
                            play(clock)
                        }
                    }
                    "viewState.seek" => {
                        clock.at = match a(1) {
                            Json::Number(n) => n.as_f64().map(|x| clock.clamp(x)),
                            Json::String(t) => time::parse_iso(&t).map(|x| clock.clamp(x)),
                            _ => None,
                        }
                    }
                    "viewState.seekProgress" => {
                        if let (Some(f), Some(t), Some(p)) = (clock.from, clock.to, num(&a(1))) {
                            clock.at = Some(f + p.clamp(0.0, 1.0) * (t - f));
                        }
                    }
                    "viewState.setSpeed" => {
                        if let Some(x) = num(&a(1)) {
                            clock.speed = x;
                        }
                    }
                    "viewState.setLoop" => clock.looping = a(1).as_bool().unwrap_or(false),
                    _ => {
                        let st = a(1);
                        if let Some(x) = num(&st["from"]) {
                            clock.from = Some(x);
                        }
                        if let Some(x) = num(&st["to"]) {
                            clock.to = Some(x);
                        }
                        if let Some(x) = num(&st["speed"]) {
                            clock.speed = x;
                        }
                        if let Some(l) = st["loop"].as_bool() {
                            clock.looping = l;
                        }
                    }
                }
            }
            "viewState.holdReactionOrder" => {
                self.reaction_orders.insert(text(0), a(1));
            }

            "layout.toggleLane" => {
                let lane = text(0);
                let collapsed = !self.collapsed_lanes.contains(&lane);
                self.invoke("layout.setLaneCollapsed", &[json!(lane), json!(collapsed)]);
            }
            "layout.setLaneCollapsed" => {
                let lane = text(0);
                let collapsed = a(1).as_bool().unwrap_or(false);
                let has = self.collapsed_lanes.contains(&lane);
                if collapsed && !has {
                    self.collapsed_lanes.push(lane);
                } else if !collapsed && has {
                    self.collapsed_lanes.retain(|l| *l != lane);
                }
            }
            "layout.resetTemplateLayout" => {
                self.collapsed_lanes.clear();
                self.closed_template_panels.clear();
            }

            "presence.setAvailability" => self.availability = text(0),
            "presence.setActivity" => {
                let act = a(0);
                let (ty, id) = (act["type"].clone(), act.get("id").cloned());
                if let Some(pos) = self
                    .activities
                    .iter()
                    .position(|x| x["type"] == ty && x.get("id").cloned() == id)
                {
                    self.activities[pos] = act;
                } else {
                    self.activities.push(act);
                }
            }
            "presence.clearActivity" => {
                let (ty, id) = (a(0), a(1));
                self.activities
                    .retain(|x| !(x["type"] == ty && (id.is_null() || x.get("id") == Some(&id))));
            }

            "identity.markRead" => {
                let node = a(0);
                let space = json!(self.space.clone().unwrap_or_default());
                let now = json!(time::now_iso());
                match self.own_records.iter_mut().find(|r| {
                    r["entity"] == "ReadMarker"
                        && r["fields"]["nodeId"] == node
                        && r["fields"]["spaceUuid"] == space
                }) {
                    Some(r) => r["fields"]["lastReadAt"] = now,
                    None => self.own_records.push(json!({
                        "entity": "ReadMarker", "id": format!("host:read:{}", s(&node)),
                        "fields": { "nodeId": node, "spaceUuid": space, "lastReadAt": now },
                    })),
                }
            }
            "identity.updateOwnProfile" => {
                if let Some(f) = a(0).as_object() {
                    for k in ["firstName", "lastName", "handle", "bio"] {
                        if let Some(v) = f.get(k) {
                            self.own_profile.insert(k.into(), v.clone());
                        }
                    }
                }
            }
            "identity.setOwnProfileImage" => {
                let field = text(0);
                if field == "avatar" || field == "coverImage" {
                    match a(1) {
                        Json::String(url) if !url.is_empty() => {
                            self.own_profile.insert(field, json!(url));
                        }
                        _ => {
                            self.own_profile.remove(&field);
                        }
                    }
                }
            }
            "identity.updateOwnLocation" => {
                let mut loc = self
                    .own_profile
                    .get("location")
                    .cloned()
                    .unwrap_or(json!({}));
                if let (Some(l), Some(u)) = (loc.as_object_mut(), a(0).as_object()) {
                    for k in ["latitude", "longitude", "city", "country"] {
                        if let Some(v) = u.get(k) {
                            l.insert(k.into(), v.clone());
                        }
                    }
                }
                self.own_profile.insert("location".into(), loc);
            }

            "spaceSettings.prepareSpaceImage" | "spaceSettings.setModuleVisible" => {}
            "spaceSettings.setViewVisible" => {
                if let Some(id) = self.space.clone() {
                    let set = self.hidden_views.entry(id).or_default();
                    if a(1).as_bool().unwrap_or(true) {
                        set.remove(&text(0));
                    } else {
                        set.insert(text(0));
                    }
                }
            }
            "spaceSettings.setMyModuleSetting" => {
                if let Some(id) = self.space.clone() {
                    let k = (id, text(0), text(1));
                    match args.get(2) {
                        Some(v) => {
                            self.my_settings.insert(k, v.clone());
                        }
                        None => {
                            self.my_settings.remove(&k);
                        }
                    }
                }
            }

            "appearance.switchTemplate" | "appearance.setSpaceTemplateOverride" => {
                if let Some(id) = self.space.clone() {
                    self.template_override.insert(id, text(0));
                }
            }
            "appearance.applyTheme" => {
                if let Some(id) = self.space.clone() {
                    self.theme_pin.insert(id, text(0));
                }
            }
            "appearance.clearSpaceThemePin" => {
                if let Some(id) = self.space.clone() {
                    self.theme_pin.remove(&id);
                }
            }
            "appearance.setSpaceThemeOverride" => {
                if let Some(id) = self.space.clone() {
                    let v = text(0);
                    if v.starts_with(HOST_PREFIX) {
                        self.theme_pin.remove(&id);
                    } else {
                        self.theme_pin.insert(id, v);
                    }
                }
            }
            "appearance.setThemeMode" => self.theme_mode = text(0),
            _ => return Invoked::Unknown,
        }
        Invoked::Done
    }

    /// Every state member read now, for diffing into change events.
    pub fn snapshot(&self) -> BTreeMap<&'static str, Json> {
        Self::state_members()
            .filter_map(|p| self.read(p).map(|v| (p, v)))
            // The policy is re-read with the space: a different space is a
            // `policy` event even where both read the same preset.
            .map(|(p, v)| match p {
                "spaceSettings.policy" => (p, json!([self.space, v])),
                _ => (p, v),
            })
            .collect()
    }

    /// The change events between two snapshots, per contract, in each
    /// contract's own order (step 6 of running a vector).
    pub fn events_between(
        before: &BTreeMap<&'static str, Json>,
        after: &BTreeMap<&'static str, Json>,
    ) -> BTreeMap<String, Vec<String>> {
        let moved: BTreeSet<&str> = before
            .iter()
            .filter(|(k, v)| after.get(*k) != Some(*v))
            .map(|(k, _)| *k)
            .collect();
        let mut out = BTreeMap::new();
        for c in spec::contracts()
            .contracts
            .iter()
            .filter(|c| spec::provides(&c.id))
        {
            let evs: Vec<String> = c
                .events
                .iter()
                .filter(|e| e.changes.iter().any(|m| moved.contains(m.as_str())))
                .map(|e| e.name.clone())
                .collect();
            if !evs.is_empty() {
                out.insert(c.id.clone(), evs);
            }
        }
        out
    }
}

fn play(clock: &mut Clock) {
    if !clock.can_play() {
        return;
    }
    if clock.at.is_none() || clock.at == clock.to {
        clock.at = clock.from;
    }
    clock.playing = true;
}
