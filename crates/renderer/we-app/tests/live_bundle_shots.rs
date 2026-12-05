//! Screenshots of the live Coasys bundle (`bundles/coasys.bundle.json`, on
//! the host contracts since dev #643/#644/#647/#661/#662) rendered by the
//! Rust app over the recorded data (`fixtures/coasys/snapshot.json`). The
//! recording predates the bundle, so data the bundle now reads through a
//! data-layer contract (workflows, vocabulary, entities, shell) is absent:
//! these pictures show what the UI contracts carry today, not parity.
//!
//! ```sh
//! WE_SHOTS_ROUTES=index,people WE_SHOTS_THEMES=glow \
//!   cargo test --release -p we-app --test live_bundle_shots -- --ignored --nocapture
//! ```
//!
//! Writes `target/live-bundle-shots/<route>-<theme>.png` and prints, per
//! route, the resolve warnings that name a contract namespace.

#[path = "support/gpu.rs"]
mod gpu;

use std::collections::BTreeSet;
use std::path::PathBuf;
use std::sync::Arc;

use egui::Vec2;
use egui_kittest::Harness;
use serde_json::Value as Json;
use we_app::gallery::load_theme_set;
use we_app::RendererApp;
use we_data::{OfflineData, StoreMap};
use we_egui::Registry;
use we_screen::{ScreenSchema, ScreenState};
use we_template::{AppSpec, Bundle, LocalState, NoParts, Runtime, SchemaNode, StaticHost};

const BUNDLE: &str = include_str!("../../../../bundles/coasys.bundle.json");
const SNAPSHOT: &str = include_str!("../../fixtures/coasys/snapshot.json");
const SEED_MAP: &str = include_str!("../../we-data/data/storemap-offline.json");

fn app_for(truth: &Json, id: &str, theme: &we_style::Theme) -> Result<RendererApp, String> {
    let map = StoreMap::parse(SEED_MAP).map_err(|e| format!("seed map: {e}"))?;
    let data = OfflineData::from_route(truth, id, Some(&map))?;
    let bundle = Bundle::parse(BUNDLE).map_err(|e| format!("bundle: {e}"))?;
    let spec = AppSpec {
        bundle: bundle.name.clone().into(),
        app: bundle.app.clone(),
        template: bundle.templates.as_deref().and_then(|t| t.first()).cloned(),
        pages: bundle.pages.clone().unwrap_or_default(),
        boot: bundle.boot_screen.clone(),
    };
    let path = truth["routes"][id]["rust"]
        .as_str()
        .ok_or_else(|| format!("routes.{id}.rust is not a path"))?;
    let screen = ScreenState::desktop(
        ScreenSchema {
            pages: bundle
                .pages
                .as_deref()
                .unwrap_or_default()
                .iter()
                .map(|p| p.id.clone())
                .collect(),
            ..ScreenSchema::default()
        },
        path,
    );
    let placeholder: SchemaNode =
        serde_json::from_value(serde_json::json!({ "type": "Column" })).unwrap();
    let registry = Registry::with_builtins();
    let types: std::collections::HashSet<&'static str> = registry.type_names().collect();
    let mut app = RendererApp::new(placeholder, "coasys", data.bag.clone(), screen, registry);
    app.session.set_runtime(
        Runtime::app(spec, data.bag.clone(), LocalState::new())
            .with_sources(Some(data.source()), Arc::new(NoParts))
            .with_dollar_types(move |ty| types.contains(ty)),
    );
    app.session.host = Box::new(StaticHost::new(data.bag.clone()));
    app.theme = theme.clone();
    Ok(app)
}

#[test]
#[ignore = "needs a wgpu adapter; see the module docs for the command"]
fn live_bundle_shots() {
    let out = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../target/live-bundle-shots");
    std::fs::create_dir_all(&out).unwrap();
    let truth: Json = serde_json::from_str(SNAPSHOT).expect("snapshot parses");
    let set = load_theme_set();
    let pick = |name: &str, all: &str| std::env::var(name).unwrap_or_else(|_| all.to_string());
    let routes = pick("WE_SHOTS_ROUTES", "index,people,about");
    let themes = pick("WE_SHOTS_THEMES", "glow");
    for route in routes.split(',').map(str::trim) {
        for theme_id in themes.split(',').map(str::trim) {
            let (theme, _) = set.theme(theme_id);
            let mut app = app_for(&truth, route, theme).expect("route loads");
            app.session.resolve();
            let contract_warnings: BTreeSet<String> = app
                .session
                .stats()
                .warnings
                .iter()
                .map(|w| w.to_string())
                .filter(|w| {
                    we_contracts_names()
                        .iter()
                        .any(|ns| w.contains(&format!("{ns}.")))
                })
                .collect();
            let mut harness = Harness::builder()
                .renderer(gpu::serial())
                .with_size(Vec2::new(1440.0, 900.0))
                .with_pixels_per_point(1.0)
                .allow_missing_glyphs()
                .with_context_setup(we_egui::install_media)
                .with_accessibility_check(false)
                .build_ui_state(|ui, app: &mut RendererApp| app.frame_body(ui), app);
            harness.run_steps(6);
            for _ in 0..150 {
                if !harness.ctx.has_pending_images() {
                    break;
                }
                std::thread::sleep(std::time::Duration::from_millis(20));
                harness.step();
            }
            harness.run_steps(2);
            let image = harness.render().expect("wgpu render");
            let file = out.join(format!("{route}-{theme_id}.png"));
            image.save(&file).expect("write png");
            println!(
                "{} ({} contract warnings)",
                file.display(),
                contract_warnings.len()
            );
            for w in contract_warnings.iter().take(10) {
                println!("  {w}");
            }
        }
    }
}

fn we_contracts_names() -> &'static [&'static str] {
    &[
        "navigation",
        "viewState",
        "layout",
        "presence",
        "identity",
        "spaceSettings",
        "appearance",
    ]
}
