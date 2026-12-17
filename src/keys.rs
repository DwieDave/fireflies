//! ~/.config/fireflies/app/keys.json: string or object actions, reloaded live.
//!
//! ```json
//! {
//!   "global":   { "ctrl-shift-t": "tab.new", "ctrl-1": "tab.select:1" },
//!   "terminal": { "ctrl-left": "send:\u001bb", "ctrl-shift-t": "terminal" },
//!   "layout:terminals": { "ctrl-]": "space.next" },
//!   "mod:editor": { "ctrl-s": "editor.save" }
//! }
//! ```
//!
//! An action is a command (`pane.split:right`: the value fills its first
//! argument), an object (`{"command":"layout.resize","args":{"id":"sidebar","px":240}}`),
//! `send:<text>` (types into the focused terminal),
//! `<mod>.<command>` (delivered to that mod's `nextCommand()`), or `terminal`
//! (the program gets the key: the binding is switched off where this section
//! applies).

use gpui::{App, KeyBinding, KeyBindingContextPredicate, NoAction};
use std::rc::Rc;
use gpui_shell::action::ShellAction;
use std::collections::BTreeMap;

/// The reserved shortcut that restores the default layout and keys.
pub const ESCAPE_HATCH: &str = "ctrl-alt-shift-escape";

/// The shipped keys: prefix-free; plain ctrl+letter always stays with the
/// program. Fireflies uses ctrl+shift (defaults/keys.json), or cmd on macOS
/// (defaults/keys.macos.json, with Mac terminal editing keys).
#[cfg(not(target_os = "macos"))]
pub const DEFAULTS: &str = include_str!("../defaults/keys.json");
#[cfg(target_os = "macos")]
pub const DEFAULTS: &str = include_str!("../defaults/keys.macos.json");

// Exact originals from release tags, deduplicated across v0.1.4–v0.1.15.
// Keep these when defaults change: only untouched shipped files may migrate.
#[cfg(any(not(target_os = "macos"), test))]
const SHIPPED_KEYS: &[&str] = &[
    include_str!("keys/shipped/v0.1.4-keys.json"),
    include_str!("keys/shipped/v0.1.5-keys.json"),
    include_str!("keys/shipped/v0.1.12-keys.json"),
    // Fireflies' keys before pane.park / pane.unpark.
    include_str!("keys/shipped/fireflies-1-keys.json"),
];
#[cfg(any(target_os = "macos", test))]
const SHIPPED_MACOS_KEYS: &[&str] = &[
    include_str!("keys/shipped/v0.1.4-keys.macos.json"),
    include_str!("keys/shipped/v0.1.5-keys.macos.json"),
    // Herdr's macOS keys before Fireflies added Nocturne's (layout:nocturne, mod:nocturne-browser).
    include_str!("keys/shipped/v0.1.14-keys.macos.json"),
    // Herdr 0.1.15's, so a keys.json installed by it upgrades to Fireflies' too.
    include_str!("keys/shipped/v0.1.15-keys.macos.json"),
    // Fireflies' first Nocturne keys, before cmd-shift-g opened the GitHub window.
    include_str!("keys/shipped/fireflies-nocturne-keys.macos.json"),
    // With cmd-shift-g, before pane.park / pane.unpark / pane.equalize keys.
    include_str!("keys/shipped/fireflies-github-keys.macos.json"),
    // With park and equalize, before cmd-shift-r opened the script runner.
    include_str!("keys/shipped/fireflies-park-keys.macos.json"),
    // With cmd-shift-r, before cmd-shift-a opened the notifications overview.
    include_str!("keys/shipped/fireflies-scripts-keys.macos.json"),
    // With cmd-shift-a, before cmd-alt-g gridified the tab's panes.
    include_str!("keys/shipped/fireflies-notify-keys.macos.json"),
    // With cmd-alt-g, before cmd-alt-p pinned the focused agent.
    include_str!("keys/shipped/fireflies-gridify-keys.macos.json"),
    // With cmd-alt-p, before cmd-g opened the git window instead of lazygit.
    include_str!("keys/shipped/fireflies-pin-keys.macos.json"),
    // With the git window on cmd-g, before cmd-p / cmd-shift-f opened the file picker and grep, and the editor's keys.
    include_str!("keys/shipped/fireflies-git-keys.macos.json"),
    // With the editor and picker keys, before the keyboard keys for the sidebar, tab strip, header, toasts and windows.
    include_str!("keys/shipped/fireflies-editor-keys.macos.json"),
    // With the keyboard keys, before cmd-shift-v switched the editor's Markdown preview.
    include_str!("keys/shipped/fireflies-keyboard-keys.macos.json"),
    // With cmd-shift-v for the markdown preview, before cmd-k ? opened the editor's key list.
    include_str!("keys/shipped/fireflies-preview-keys.macos.json"),
    // With cmd-k ? for the editor's key list, before cmd-ctrl-arrows resized panes, cmd-alt-shift-[ / ] moved a pinned
    // agent in the jar, and cmd-alt-r / cmd-alt-shift-r renamed the tab / space in place of f2 / shift-f2.
    include_str!("keys/shipped/fireflies-keylist-keys.macos.json"),
    // With the resize, jar and rename keys, before cmd-shift-n / o / ; opened the folder list, the processes deck and
    // the scratchpad, and cmd-k ] / [ / w / z stepped and closed the editor's tabs and switched its word wrap.
    include_str!("keys/shipped/fireflies-resize-keys.macos.json"),
    // With cmd-shift-n / o / ; and the editor's cmd-k ] / [ / w / z, under the mods' names before they lost their prefix
    // (`mod:nocturne-editor`, `nocturne-editor.save`), before cmd-k shift-l / shift-h moved the editor's shown tab,
    // cmd-k o / shift-o popped it out and in, and cmd-k t opened its menu.
    include_str!("keys/shipped/fireflies-tabkeys-keys.macos.json"),
    // With the mods under their new names and the editor's tab keys, before cmd-shift-b opened the Databases window.
    include_str!("keys/shipped/fireflies-panes-keys.macos.json"),
    // With cmd-shift-b for the Databases window, before the Nocturne layout's cmd-] / cmd-[ walked the agents and then the
    // shelf's pinned panes (nocturne.agent-next / agent-prev) in place of the core's agent.next / agent.prev.
    include_str!("keys/shipped/fireflies-databases-keys.macos.json"),
    // With the walk on cmd-] / cmd-[ and cmd-s for the Databases window, before a whole tab got its keys: cmd-alt-shift-p pins
    // it to the jar's shelf (nocturne.pin-tab), cmd-alt-shift-s moves it to another space (nocturne.tab-to-space).
    include_str!("keys/shipped/fireflies-walk-keys.macos.json"),
    // With a tab's keys, before the default layout (layout:main) got the windows' keys Nocturne has:
    // cmd-g, cmd-shift-g, cmd-shift-b, cmd-shift-o and cmd-shift-r open Git, GitHub, Databases, Processes and Scripts (mod.open).
    include_str!("keys/shipped/fireflies-tabkeys2-keys.macos.json"),
    // With the default layout's window keys, before Herdr 0.1.16's cmd-m (window.minimize) and the terminal's
    // cmd-a (terminal.select_all) came in with the upstream merge.
    include_str!("keys/shipped/fireflies-upstream0116-keys.macos.json"),
    // With upstream 0.1.16's keys, before cmd-shift-y opened the orchestration desk.
    include_str!("keys/shipped/fireflies-orchestra-keys.macos.json"),
];

#[derive(serde::Deserialize)]
#[serde(untagged)]
enum Binding {
    String(String),
    Object(serde_json::Map<String, serde_json::Value>),
}

type Sections = BTreeMap<String, BTreeMap<String, Binding>>;

/// Kept separate from string actions so colon payloads always stay literal.
#[derive(Clone, PartialEq, gpui::Action, serde::Deserialize)]
#[action(no_json)]
pub struct CommandBinding {
    pub value: serde_json::Map<String, serde_json::Value>,
}

impl CommandBinding {
    pub fn command(&self) -> Result<(String, serde_json::Value), String> {
        use serde_json::{Value, json};
        if let Some(key) = self.value.keys().find(|k| !matches!(k.as_str(), "command" | "args")) {
            return Err(format!("unknown key binding field {key:?}; use command and args"));
        }
        let name = self.value.get("command").and_then(Value::as_str)
            .ok_or("key binding command must be a string")?;
        let name = current(name);
        let command = crate::commands::find(&name).ok_or_else(|| format!("unknown key binding command {name:?}"))?;
        let args = self.value.get("args").cloned().unwrap_or_else(|| json!({}));
        if !args.is_object() {
            return Err(format!("{name}: key binding args must be an object"));
        }
        crate::commands::validate_args(command, &args)?;
        Ok((name, args))
    }
}

fn defaults() -> Sections {
    serde_json::from_str(DEFAULTS).expect("defaults/keys.json is valid")
}

/// Every binding as `(section, keys, action)`, for the keybind help.
pub fn listing() -> Vec<(String, String, String)> {
    let text = std::fs::read_to_string(path()).unwrap_or_default();
    let sections: Sections = serde_json::from_str(&text).unwrap_or_else(|_| defaults());
    let mut out = Vec::new();
    for (s, keys) in sections {
        for (k, a) in keys {
            match a {
                Binding::String(a) => {
                    let a = current(&a);
                    if !gone_mod(&a) {
                        out.push((current_section(&s), k, a));
                    }
                }
                Binding::Object(a) => out.push((current_section(&s), k, serde_json::Value::Object(a).to_string())),
            }
        }
    }
    out.push(("global".into(), ESCAPE_HATCH.into(), "app.reset".into()));
    out
}

/// A section as the mods read it: `mod:<old name>` of a renamed mod is its section now.
fn current_section(section: &str) -> String {
    match section.strip_prefix("mod:") {
        Some(m) => format!("mod:{}", crate::layout::current_mod_name(m)),
        None => section.to_owned(),
    }
}

pub fn path() -> std::path::PathBuf {
    crate::mods::app_dir().join("keys.json")
}

/// The GPUI key tab a section applies in. `global` is the window itself,
/// not "no tab": GPUI ranks a binding without one above every other, so
/// it would beat `layout:` (same depth, added earlier) and only lose to
/// `terminal` and `mod:` by order.
fn tab(section: &str) -> Result<String, String> {
    match section {
        "global" => Ok("Herdr".into()),
        "terminal" => Ok("Terminal".into()),
        s => match (s.strip_prefix("mod:"), s.strip_prefix("layout:")) {
            // A renamed mod's old name: its section applies to the mod as it is called now.
            (Some(p), _) if !p.is_empty() => Ok(format!("mod == {}", crate::layout::current_mod_name(p))),
            // While layouts/<name>.json is shown (the window's tab says which).
            (_, Some(l)) if !l.is_empty() => Ok(format!("layout == {l}")),
            _ => Err(format!("unknown section {s:?}: use \"global\", \"terminal\", \"layout:<name>\" or \"mod:<name>\"")),
        },
    }
}

/// 0.1.0's words in a keys.json from then (installed once, so still theirs):
/// projects became spaces, contexts tabs, the start popup the new tab.
pub(crate) fn current(action: &str) -> String {
    if action == "mod.open:start" {
        return "tab.new".into();
    }
    let command = |a: &str| crate::commands::find(a.split_once(':').map_or(a, |(n, _)| n)).is_some();
    // A renamed shipped mod's command (`nocturne-editor.save`): its name now.
    if let Some((m, rest)) = action.split_once('.')
        && crate::layout::current_mod_name(m) != m
    {
        return format!("{}.{rest}", crate::layout::current_mod_name(m));
    }
    for (old, new) in [("project.", "space."), ("context.", "tab.")] {
        if let Some(rest) = action.strip_prefix(old) {
            let renamed = format!("{new}{rest}");
            // Only a command that was renamed: a mod named `project` keeps its own.
            if command(&renamed) && !command(action) {
                return renamed;
            }
        }
    }
    action.to_owned()
}

/// A mod's command whose mod is gone (0.1.x's `ribbon.next`): bound to nothing.
/// A shipped mod is never gone, even before its folder is installed.
fn gone_mod(action: &str) -> bool {
    let name = action.split_once(':').map_or(action, |(n, _)| n);
    crate::commands::find(name).is_none()
        && name.split_once('.').is_some_and(|(m, _)| {
            let m = crate::layout::current_mod_name(m);
            !m.starts_with("frame-") && !crate::mods::is_shipped(m) && !crate::mods::mods_dir().join(m).is_dir()
        })
}

fn valid_action(action: &str) -> bool {
    let name = action.split_once(':').map_or(action, |(n, _)| n);
    crate::commands::find(name).is_some()
        || action == "terminal"
        || action.starts_with("send:")
        || name.split_once('.').is_some_and(|(m, c)| !m.is_empty() && !c.is_empty())
}

/// Reads keys.json, installing or updating untouched defaults, or says what's wrong.
pub fn load() -> Result<Vec<KeyBinding>, String> {
    #[cfg(not(target_os = "macos"))]
    let originals = SHIPPED_KEYS;
    #[cfg(target_os = "macos")]
    let originals = SHIPPED_MACOS_KEYS;
    parse(&load_text(&path(), DEFAULTS, originals)?)
}

fn load_text(path: &std::path::Path, defaults: &str, originals: &[&str]) -> Result<String, String> {
    let text = match std::fs::read_to_string(path) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            std::fs::write(path, defaults).map_err(|e| e.to_string())?;
            return Ok(defaults.to_owned());
        }
        Err(e) => return Err(e.to_string()),
    };
    if text != defaults && originals.contains(&text.as_str()) {
        std::fs::write(path, defaults).map_err(|e| e.to_string())?;
        return Ok(defaults.to_owned());
    }
    Ok(text)
}

pub fn parse(text: &str) -> Result<Vec<KeyBinding>, String> {
    let sections: Sections = serde_json::from_str(text).map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    let mut problems = Vec::new();
    for (section, keys) in &sections {
        let ctx = match tab(section) {
            Ok(c) => c,
            Err(e) => {
                problems.push(e);
                continue;
            }
        };
        for (keys, action) in keys {
            let string = match action {
                Binding::String(action) => Some(current(action)),
                Binding::Object(_) => None,
            };
            if let Some(action) = &string {
                if gone_mod(action) {
                    continue;
                }
                if !valid_action(action) {
                    problems.push(format!("{section}.{keys}: unknown action {action:?}"));
                    continue;
                }
            }
            if keys == ESCAPE_HATCH {
                problems.push(format!("{ESCAPE_HATCH} is reserved for resetting Fireflies"));
                continue;
            }
            let predicate = match KeyBindingContextPredicate::parse(&ctx) {
                Ok(p) => Some(Rc::new(p)),
                Err(e) => {
                    problems.push(format!("{section}: {e}"));
                    continue;
                }
            };
            let action: Box<dyn gpui::Action> = if let Binding::Object(value) = action {
                Box::new(CommandBinding { value: value.clone() })
            } else if string.as_deref() == Some("terminal") {
                // Off where this section applies; globally, simply not bound.
                if section == "global" {
                    continue;
                }
                Box::new(NoAction)
            } else {
                let action = string.as_ref().expect("string binding");
                #[cfg(target_os = "macos")]
                let native = crate::macos::action(action);
                #[cfg(not(target_os = "macos"))]
                let native: Option<Box<dyn gpui::Action>> = None;
                native.unwrap_or_else(|| Box::new(ShellAction::new(action.clone())))
            };
            let binding = KeyBinding::load(keys, action, predicate, false, None, &gpui::DummyKeyboardMapper);
            match binding {
                Ok(b) => out.push(b),
                Err(e) => problems.push(format!("{section}.{keys}: {e}")),
            }
        }
    }
    if problems.is_empty() { Ok(out) } else { Err(problems.join("; ")) }
}

/// What the keymap held before the first install (the UI kit's own keys:
/// text editing in inputs, lists), and how many bindings each install adds
/// after them (keys.json's and the reserved ones). Everything bound later (a
/// mod's `cx.bind_keys`, a kit widget binding its keys when first made)
/// follows them, so a reload of keys.json can keep it.
struct Installed {
    kit: Vec<KeyBinding>,
    ours: usize,
}
impl gpui::Global for Installed {}

/// Installs keys.json's bindings in place of the last ones: the kit's first,
/// then these and the reserved ones, then every binding made since the last
/// install (mods' tab bindings live on through a reload).
pub fn install(bindings: Vec<KeyBinding>, cx: &mut App) {
    let now: Vec<KeyBinding> = cx.key_bindings().borrow().bindings().cloned().collect();
    let (kit, later) = match cx.try_global::<Installed>() {
        Some(i) => (i.kit.clone(), now.into_iter().skip(i.kit.len() + i.ours).collect::<Vec<_>>()),
        None => (now, Vec::new()),
    };
    let reserved = [
        KeyBinding::new(ESCAPE_HATCH, ShellAction::new("app.reset"), None),
        KeyBinding::new("escape", ShellAction::new("overlay.close"), Some("Overlay")),
    ];
    let ours = bindings.len() + reserved.len();
    cx.clear_key_bindings();
    cx.bind_keys(kit.clone());
    cx.bind_keys(bindings);
    cx.bind_keys(reserved);
    cx.bind_keys(later);
    cx.set_global(Installed { kit, ours });
    // The menu bar shows the keys it finds when it's built.
    #[cfg(target_os = "macos")]
    crate::macos::refresh_menus(cx);
}

#[cfg(test)]
mod tests {
    #[test]
    fn only_byte_identical_shipped_keys_are_upgraded() {
        let dir = std::env::temp_dir().join(format!("herdr-keys-migration-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("keys.json");
        for (defaults, originals) in [
            (include_str!("../defaults/keys.json"), super::SHIPPED_KEYS),
            (include_str!("../defaults/keys.macos.json"), super::SHIPPED_MACOS_KEYS),
        ] {
            for original in originals {
                std::fs::write(&path, original).unwrap();
                assert_eq!(super::load_text(&path, defaults, originals).unwrap(), defaults);
                assert_eq!(std::fs::read_to_string(&path).unwrap(), defaults);

                // Even a whitespace-only edit is personal, not an untouched original.
                for edited in [format!("{original}\n"), original.replace("tab.new", "pane.zoom")] {
                    std::fs::write(&path, &edited).unwrap();
                    assert_eq!(super::load_text(&path, defaults, originals).unwrap(), edited);
                    assert_eq!(std::fs::read_to_string(&path).unwrap(), edited);
                }
            }
            std::fs::write(&path, defaults).unwrap();
            assert_eq!(super::load_text(&path, defaults, originals).unwrap(), defaults);
            std::fs::remove_file(&path).unwrap();
            assert_eq!(super::load_text(&path, defaults, originals).unwrap(), defaults);
            assert_eq!(std::fs::read_to_string(&path).unwrap(), defaults);
        }
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_renamed_mods_old_section_and_commands_mean_the_mod_now() {
        // An edited keys.json from before a shipped mod's rename keeps working.
        assert_eq!(super::current("nocturne-image.fit"), "preview.fit");
        assert_eq!(super::current("nocturne-image.open:a.png"), "preview.open:a.png");
        assert_eq!(super::tab("mod:nocturne-image").unwrap(), "mod == preview");
        assert_eq!(super::current_section("mod:nocturne-image"), "mod:preview");
        // The Nocturne mods' names before they lost their prefix.
        assert_eq!(super::current("nocturne-editor.save"), "editor.save");
        assert_eq!(super::current("nocturne-notifications.open"), "notifications.open");
        assert_eq!(super::tab("mod:nocturne-editor").unwrap(), "mod == editor");
        assert_eq!(super::current_section("mod:nocturne-browser"), "mod:browser");
        // Any other name stays as it is.
        assert_eq!(super::current("nocturne.picker"), "nocturne.picker");
        assert_eq!(super::tab("mod:nocturne").unwrap(), "mod == nocturne");
        assert_eq!(super::current_section("layout:nocturne"), "layout:nocturne");
    }

    #[test]
    fn keys_from_0_1_0_mean_the_same_now() {
        assert_eq!(super::current("project.select:2"), "space.select:2");
        assert_eq!(super::current("context.new"), "tab.new");
        assert_eq!(super::current("mod.open:start"), "tab.new");
        assert_eq!(super::current("pane.zoom"), "pane.zoom");
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn mac_shifted_punctuation_matches_existing_keys_files() {
        use gpui::{KeybindingKeystroke, Keystroke};
        let bindings = super::parse(include_str!("../defaults/keys.macos.json")).unwrap();
        for (base, shifted) in [("]", "}"), ("[", "{")] {
            let event = Keystroke {
                unshifted_key: Some(base.into()),
                ..Keystroke::parse(&format!("cmd-{shifted}")).unwrap()
            };
            assert!(bindings.iter().any(|binding| binding.match_keystrokes(&[event.clone()]) == Some(false)));
        }
        // Layout-derived aliases, not a US punctuation lookup table.
        for (base, shifted) in [("=", "+"), ("-", "_"), ("ö", "Ö"), ("č", "Č"), ("7", "/")] {
            let event = Keystroke {
                unshifted_key: Some(base.into()),
                ..Keystroke::parse(&format!("cmd-{shifted}")).unwrap()
            };
            for keys in [format!("cmd-shift-{base}"), format!("cmd-{shifted}")] {
                let target = KeybindingKeystroke::from_keystroke(Keystroke::parse(&keys).unwrap());
                assert!(event.should_match(&target), "{keys}");
            }
        }
        assert!(Keystroke::parse("cmd-shift-]").unwrap().unshifted_key.is_none());
        assert!(Keystroke::default().unshifted_key.is_none());
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn linux_help_binding_matches_shifted_slash() {
        // Linux reports Ctrl+Shift+/ as Ctrl+? without the Shift modifier.
        let event = gpui::Keystroke::parse("ctrl-?").unwrap();
        let defaults: serde_json::Value = serde_json::from_str(super::DEFAULTS).unwrap();
        let help = defaults["global"].as_object().unwrap().iter()
            .filter(|(_, action)| action.as_str() == Some("app.help"))
            .map(|(keys, action)| (keys.clone(), action.clone()))
            .collect::<serde_json::Map<_, _>>();
        let bindings = super::parse(&serde_json::json!({ "global": help }).to_string()).unwrap();
        assert!(bindings.iter().any(|binding| binding.match_keystrokes(&[event.clone()]) == Some(false)));
    }

    #[test]
    fn object_bindings_pass_named_typed_arguments() {
        use serde_json::json;
        for (name, args) in [
            ("layout.resize", json!({"id":"sidebar", "px":240})),
            ("tab.new", json!({"mod":"editor", "props":{"enabled":true, "items":[1,null,"a:b"]}})),
            ("app.help", json!({})),
        ] {
            let bindings = super::parse(&json!({"global":{"f6":{"command":name,"args":args}}}).to_string()).unwrap();
            assert_eq!(bindings.len(), 1);
            let action = bindings[0].action().as_any().downcast_ref::<super::CommandBinding>().unwrap();
            assert_eq!(action.command().unwrap(), (name.into(), args));
        }
        let bindings = super::parse(r#"{"global":{"f6":{"command":"app.help"}}}"#).unwrap();
        let action = bindings[0].action().as_any().downcast_ref::<super::CommandBinding>().unwrap();
        assert_eq!(action.command().unwrap(), ("app.help".into(), json!({})));
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn object_bindings_resolve_native_app_actions_after_validation() {
        use serde_json::json;
        for name in ["app.quit", "app.hide", "app.hide_others", "app.show_all", "app.settings"] {
            let bindings = super::parse(&json!({"global":{"f6":{"command":name}}}).to_string()).unwrap();
            let action = bindings[0].action().as_any().downcast_ref::<super::CommandBinding>().unwrap();
            let (command, args) = action.command().unwrap();
            assert_eq!(args, json!({}));
            let native = crate::macos::action(&command).unwrap();
            let expected = crate::macos::action(name).unwrap();
            assert!(native.partial_eq(expected.as_ref()));
            let bad = super::CommandBinding { value: json!({"command":name,"args":{"typo":true}}).as_object().unwrap().clone() };
            assert!(bad.command().is_err());
        }
    }

    #[test]
    fn bad_object_bindings_stay_bound_for_error_toasts() {
        use serde_json::json;
        for value in [
            json!({}), json!({"command":3}), json!({"command":"unknown"}),
            json!({"command":"space.new:{work}"}),
            json!({"command":"app.help","extra":true}),
            json!({"command":"app.help","args":null}),
            json!({"command":"app.help","args":[]}),
            json!({"command":"app.help","args":"{}"}),
            json!({"command":"layout.resize","args":{"typo":240}}),
            json!({"command":"layout.resize","args":{"id":123,"px":240}}),
        ] {
            let bindings = super::parse(&json!({"terminal":{"f6":value}}).to_string()).unwrap();
            assert_eq!(bindings.len(), 1, "{value}");
            assert_eq!(bindings[0].match_keystrokes(&[gpui::Keystroke::parse("f6").unwrap()]), Some(false));
            let action = bindings[0].action().as_any().downcast_ref::<super::CommandBinding>().unwrap();
            assert!(action.command().is_err(), "{value}");
        }
    }

    #[test]
    fn colon_payloads_stay_literal_including_valid_and_invalid_json() {
        use serde_json::json;
        for value in ["{work}", "{}", "{", "  {bad}", r#"{"name":"work"}"#,
            r#"{"name":"work",}"#, r#"{"name":"work"} trailing"#,
            "hello:world", "", "3", "-1", "true", "null", "[]", "[broken", r#""name""#] {
            let action = format!("space.new:{value}");
            let bindings = super::parse(&json!({"global":{"f6":action}}).to_string()).unwrap();
            let bound = bindings[0].action().as_any().downcast_ref::<gpui_shell::action::ShellAction>().unwrap();
            assert_eq!(bound.id(), action);
            let (name, payload) = bound.id().split_once(':').unwrap();
            assert_eq!(crate::commands::shorthand(crate::commands::find(name).unwrap(), payload), json!({"name":value}));
        }
        assert_eq!(crate::commands::shorthand(crate::commands::find("tab.select").unwrap(), "3"), json!({"index":3}));
    }

    /// Which shipped binding a chord runs where the keyboard is: the web pane's
    /// section (`mod:browser`) over Nocturne's and the global ones
    /// while GPUI's keyboard is inside the pane (its bar, its address field,
    /// its page after a press: src/window.rs hands it `focus`), the layout's
    /// and the global ones when the window holds it.
    #[test]
    fn the_web_panes_section_shadows_the_layout_and_global_keys_inside_it() {
        let keymap = gpui::Keymap::new(super::parse(include_str!("../defaults/keys.macos.json")).unwrap());
        let stack = |contexts: &[&str]| contexts.iter().map(|c| gpui::KeyContext::parse(c).unwrap()).collect::<Vec<_>>();
        let window = ["ShellRoot", "Herdr layout = nocturne"];
        let pane = [&window[..], &["Mod mod = browser"]].concat();
        let bar = [&pane[..], &["NocturneBrowser"]].concat();
        let address = [&bar[..], &["Input"]].concat();
        let runs = |chord: &str, at: &[&str]| {
            let (bindings, _) = keymap.bindings_for_input(&[gpui::Keystroke::parse(chord).unwrap()], &stack(at));
            bindings.first().and_then(|b| b.action().as_any().downcast_ref::<super::ShellAction>().map(|a| a.id().to_owned()))
        };
        for at in [&pane[..], &bar[..], &address[..]] {
            assert_eq!(runs("cmd-p", at).as_deref(), Some("browser.url"), "{at:?}");
            assert_eq!(runs("cmd-l", at).as_deref(), Some("browser.url"));
            assert_eq!(runs("cmd-r", at).as_deref(), Some("browser.reload"));
            assert_eq!(runs("cmd-[", at).as_deref(), Some("browser.back"));
            assert_eq!(runs("cmd-]", at).as_deref(), Some("browser.forward"));
            assert_eq!(runs("cmd-alt-i", at).as_deref(), Some("browser.inspect"));
            // The app's other keys still work inside it.
            assert_eq!(runs("cmd-t", at).as_deref(), Some("tab.new"));
            assert_eq!(runs("cmd-shift-p", at).as_deref(), Some("app.palette"));
        }
        // The window holding the keys (a pane focused without a click): Nocturne's and the app's.
        assert_eq!(runs("cmd-p", &window).as_deref(), Some("nocturne.picker"));
        assert_eq!(runs("cmd-[", &window).as_deref(), Some("nocturne.agent-prev"));
        assert_eq!(runs("cmd-]", &window).as_deref(), Some("nocturne.agent-next"));
        assert_eq!(runs("cmd-l", &window), None);
        // The editor pane likewise (it takes the keyboard on `focus`): cmd-s saves, not Nocturne's fold.
        let editor = [&window[..], &["Mod mod = editor"]].concat();
        assert_eq!(runs("cmd-s", &editor).as_deref(), Some("editor.save"));
        assert_eq!(runs("cmd-s", &window).as_deref(), Some("nocturne.fold"));
        // The Databases window likewise: cmd-s opens its review of the staged changes.
        let databases = [&window[..], &["Mod mod = databases"]].concat();
        assert_eq!(runs("cmd-s", &databases).as_deref(), Some("databases.save"));
    }

    /// keys.json edited while the app runs: each reload replaces its bindings,
    /// while a mod's own (`cx.bind_keys`: the web pane's tab, the picker's, the
    /// forms') and the kit's stay bound, once each.
    #[gpui::test]
    fn a_mods_bindings_survive_a_keys_json_reload(cx: &mut gpui::TestAppContext) {
        cx.update(|cx| {
            // The kit's, bound at its init, before the first install.
            cx.bind_keys([gpui::KeyBinding::new("up", super::ShellAction::new("kit::up"), Some("Input"))]);
            super::install(super::parse(r#"{"global":{"cmd-t":"tab.new"}}"#).unwrap(), cx);
            // A mod binds tab in its own key context (once: it keeps no copy to bind again).
            cx.bind_keys([gpui::KeyBinding::new("tab", super::ShellAction::new("nocturne_browser::tab"), Some("NocturneBrowser"))]);
            for edited in [r#"{"global":{"cmd-t":"tab.new","cmd-y":"space.new"}}"#, r#"{"global":{"cmd-y":"tab.new"}}"#] {
                super::install(super::parse(edited).unwrap(), cx);
            }
            let keymap = cx.key_bindings();
            let keymap = keymap.borrow();
            let runs = |chord: &str, at: &str| {
                let (bindings, _) = keymap.bindings_for_input(&[gpui::Keystroke::parse(chord).unwrap()], &[gpui::KeyContext::parse(at).unwrap()]);
                bindings.iter().map(|b| b.action().as_any().downcast_ref::<super::ShellAction>().unwrap().id().to_owned()).collect::<Vec<_>>()
            };
            assert_eq!(runs("tab", "NocturneBrowser"), ["nocturne_browser::tab"], "the mod's tab, once");
            assert_eq!(runs("up", "Input"), ["kit::up"]);
            assert_eq!(runs("cmd-y", "Herdr"), ["tab.new"], "the last keys.json's");
            assert!(runs("cmd-t", "Herdr").is_empty(), "an earlier keys.json's are gone");
            // kit, keys.json's one, the two reserved, the mod's.
            assert_eq!(keymap.bindings().count(), 5);
        });
    }

    /// A form's ctrl-tab (form-keys.ts binds it in "Form > Input" and
    /// "FormOpen") goes before the app's tab switching (keys.json's global
    /// ctrl-tab): out of a text area, whose tab is an indent, and from any
    /// stop of a form a pane says is open. A pane without a form keeps the
    /// app's.
    #[gpui::test]
    fn a_forms_ctrl_tab_goes_before_the_apps(cx: &mut gpui::TestAppContext) {
        cx.update(|cx| {
            super::install(super::parse(include_str!("../defaults/keys.macos.json")).unwrap(), cx);
            for (keystroke, action, context) in [
                ("ctrl-tab", "form::tab", "Form > Input"),
                ("ctrl-shift-tab", "form::tab_back", "Form > Input"),
                ("ctrl-tab", "form::tab", "FormOpen"),
                ("ctrl-shift-tab", "form::tab_back", "FormOpen"),
            ] {
                cx.bind_keys([gpui::KeyBinding::new(keystroke, super::ShellAction::new(action), Some(context))]);
            }
            let keymap = cx.key_bindings();
            let keymap = keymap.borrow();
            let first = |chord: &str, stack: &[&str]| {
                let stack: Vec<_> = stack.iter().map(|c| gpui::KeyContext::parse(c).unwrap()).collect();
                let (bindings, _) = keymap.bindings_for_input(&[gpui::Keystroke::parse(chord).unwrap()], &stack);
                bindings.first().map(|b| b.action().as_any().downcast_ref::<super::ShellAction>().unwrap().id().to_owned())
            };
            let area = ["Herdr", "Mod mod = github", "Form", "Input"];
            assert_eq!(first("ctrl-tab", &area).as_deref(), Some("form::tab"));
            assert_eq!(first("ctrl-shift-tab", &area).as_deref(), Some("form::tab_back"));
            let open = ["Herdr", "Mod mod = github", "Form FormOpen"];
            assert_eq!(first("ctrl-tab", &open).as_deref(), Some("form::tab"));
            // A pane that shows no form, and a text field outside any form: the app's tabs.
            assert_eq!(first("ctrl-tab", &["Herdr", "Mod mod = github", "Form"]).as_deref(), Some("tab.next"));
            assert_eq!(first("ctrl-shift-tab", &["Herdr", "Input"]).as_deref(), Some("tab.prev"));
        });
    }

    #[test]
    fn shipped_keys_load() {
        for keys in [include_str!("../defaults/keys.json"), include_str!("../defaults/keys.macos.json")] {
            assert_eq!(super::parse(keys).err(), None);
        }
    }
}
