mod bridge;
mod google;
mod library;
mod store;
mod trakt;
use gtk::{glib, prelude::*};
use std::{env, process::ExitCode};
use store::Store;
use webkit2gtk::{
    NavigationPolicyDecision, NavigationPolicyDecisionExt, PolicyDecisionExt, ScriptDialogType,
    SettingsExt, URIRequestExt, WebView, WebViewExt,
};

const HTML: &str = include_str!(concat!(env!("OUT_DIR"), "/ritmo.html"));

fn open_window(app: &gtk::Application) {
    if let Some(window) = app.active_window() {
        window.present();
        return;
    }
    let window = gtk::ApplicationWindow::builder()
        .application(app)
        .title("Monk Tracker · Monk Mode")
        .icon_name("monk-tracker")
        .default_width(1112)
        .default_height(860)
        .build();
    #[cfg(feature = "smoke")]
    if let Ok(size) = env::var("RITMO_WIDTH") {
        let height = env::var("RITMO_HEIGHT")
            .ok()
            .and_then(|v| v.parse().ok())
            .unwrap_or(860);
        window.set_default_size(size.parse().unwrap_or(1112), height);
    }
    let store = match Store::open() {
        Ok(s) => s,
        Err(e) => {
            let dialog = gtk::MessageDialog::new(
                Some(&window),
                gtk::DialogFlags::MODAL,
                gtk::MessageType::Error,
                gtk::ButtonsType::Close,
                &e.to_string(),
            );
            dialog.run();
            dialog.close();
            window.close();
            return;
        }
    };
    let view = WebView::new();
    if let Some(settings) = WebViewExt::settings(&view) {
        settings.set_enable_write_console_messages_to_stdout(true);
        settings.set_enable_page_cache(false);
    }
    // Only the bundled document may access the native storage bridge.
    view.connect_decide_policy(|_, decision, _| {
        if let Some(nav) = decision.downcast_ref::<NavigationPolicyDecision>() {
            let uri = nav
                .navigation_action()
                .and_then(|action| action.request())
                .and_then(|request| request.uri());
            if uri.as_deref() != Some("about:blank") {
                decision.ignore();
                return true;
            }
        }
        false
    });
    // The synchronous bridge acknowledges an atomic write before the window can close.
    view.connect_script_dialog(move |view, dialog| {
        if dialog.dialog_type() != ScriptDialogType::Prompt {
            return false;
        }
        let payload = dialog.prompt_get_default_text().unwrap_or_default();
        let reply = match dialog.message().as_deref() {
            Some("ritmo:restart") => {
                let web = view.clone();
                glib::idle_add_local_once(move || load_page(&web));
                Ok("ok".into())
            }
            Some("ritmo:quit") => {
                let web = view.clone();
                glib::idle_add_local_once(move || web.try_close());
                Ok("ok".into())
            }
            Some("ritmo:native") => Ok(bridge::start(view, &payload).unwrap_or_default()),
            Some("ritmo:load") => store.load(),
            Some("ritmo:save") => store.save(&payload).map(|_| "ok".to_owned()),
            Some("ritmo:backups") => store.backups().map(|v| serde_json::to_string(&v).unwrap()),
            Some("ritmo:restore") => store.restore(&payload).map(|_| "ok".to_owned()),
            Some("ritmo:export") => store.export(),
            _ => return false,
        };
        dialog.prompt_set_text(&reply.unwrap_or_else(|err| format!("erro: {err}")));
        true
    });
    view.connect_close(glib::clone!(@weak window => move |_| window.close()));
    view.set_hexpand(true);
    view.set_vexpand(true);
    window.add(&view);
    load_page(&view);
    window.show_all();
}

fn load_page(view: &WebView) {
    #[cfg(feature = "smoke")]
    let test_page;
    let page = HTML;
    #[cfg(feature = "smoke")]
    let page = if env::var_os("RITMO_SMOKE").is_some() {
        test_page = page.replace(
            "<!--script-->",
            concat!("<script>", include_str!("../tests/smoke.js"), "</script>"),
        );
        &test_page
    } else {
        page
    };
    view.load_html(page, None);
}

fn main() -> ExitCode {
    match env::args().nth(1).as_deref() {
        Some("--help" | "-h") => println!(
            "monk-tracker [open | check | backups | restore <nome> | --version]\nAbra, valide, liste ou restaure os dados locais."
        ),
        Some("--version") => println!("Monk Tracker {}", env!("CARGO_PKG_VERSION")),
        Some("check") => match Store::open().and_then(|store| store.load()) {
            Ok(raw) => println!(
                "{}",
                if raw == "null" {
                    "Nenhum perfil salvo."
                } else {
                    "Dados válidos."
                }
            ),
            Err(e) => {
                eprintln!("{e}");
                return ExitCode::FAILURE;
            }
        },
        Some("backups") => match Store::open().and_then(|store| store.backups()) { Ok(v)=>println!("{}",serde_json::to_string_pretty(&v).unwrap()), Err(e)=>{eprintln!("{e}");return ExitCode::FAILURE;} },
        Some("restore") => match env::args().nth(2) { Some(n)=>match Store::open().and_then(|s|s.restore(&n)){Ok(())=>println!("Backup restaurado."),Err(e)=>{eprintln!("{e}");return ExitCode::FAILURE;}}, None=>{eprintln!("Uso: monk-tracker restore <nome>");return ExitCode::FAILURE;} },
        None | Some("open") => {
            glib::set_prgname(Some("monk-tracker"));
            glib::set_application_name("Monk Tracker");
            let flags = if cfg!(feature = "smoke") {
                gtk::gio::ApplicationFlags::NON_UNIQUE
            } else {
                Default::default()
            };
            let app = gtk::Application::new(Some("br.monk.tracker"), flags);
            app.connect_activate(open_window);
            return ExitCode::from(app.run_with_args(&["monk-tracker"]).value() as u8);
        }
        _ => {
            eprintln!("Use monk-tracker --help");
            return ExitCode::FAILURE;
        }
    }
    ExitCode::SUCCESS
}
