use crate::{
    library::{self, Reply},
    trakt,
};
use gtk::prelude::ObjectExt;
use gtk::{gio, glib};
use serde_json::{Value, json};
use webkit2gtk::{WebView, WebViewExt};

fn open_page(data: &Value) -> Reply {
    let id = data["id"].as_u64().unwrap_or(0);
    let url = match data["page"].as_str() {
        Some("goodreads") => "https://www.goodreads.com/review/import".to_owned(),
        Some("apps") => "https://developer.trakt.tv/apps".to_owned(),
        Some("exports") => "https://app.trakt.tv/settings/data".to_owned(),
        Some("activate") => match data["url"]
            .as_str()
            .unwrap_or_default()
            .trim_end_matches('/')
        {
            url @ ("https://auth.trakt.tv/activate" | "https://trakt.tv/activate") => url.into(),
            _ => return Err("Endereço de autorização inválido.".into()),
        },
        Some("book") if id > 0 => format!("https://www.goodreads.com/book/show/{id}"),
        Some("film") if id > 0 => format!("https://trakt.tv/movies/{id}"),
        Some("series") if id > 0 => format!("https://trakt.tv/shows/{id}"),
        _ => return Err("Endereço não autorizado.".into()),
    };
    gio::AppInfo::launch_default_for_uri(&url, None::<&gio::AppLaunchContext>)
        .map_err(|_| "Não foi possível abrir o navegador.")?;
    Ok(Value::Null)
}

fn dispatch(raw: &str) -> Reply {
    if raw.len() > 64 * 1024 * 1024 {
        return Err("Arquivo muito grande.".into());
    }
    let message: Value = serde_json::from_str(raw).map_err(|_| "Solicitação inválida.")?;
    let req = &message["request"];
    match message["service"].as_str() {
        Some("open") => open_page(req),
        Some("goodreads") => library::goodreads(req["file"].as_str().ok_or("Selecione o CSV.")?),
        Some("json") => library::trakt_file(
            req["file"].as_str().ok_or("Selecione o JSON.")?,
            req["watched"] == true,
        ),
        Some("trakt") => trakt::handle(req),
        Some("google") => crate::google::handle(req),
        _ => Err("Integração desconhecida.".into()),
    }
}

pub fn start(web: &WebView, payload: &str) -> Option<String> {
    let (id, data) = payload.split_once(':')?;
    if id.len() != 32 || !id.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    let request = data.to_owned();
    let id = id.to_owned();
    let weak = web.downgrade();
    glib::MainContext::default().spawn_local(async move {
        let result = gio::spawn_blocking(move || dispatch(&request)).await;
        let reply = match result {
            Ok(Ok(value)) => json!({"value":value}),
            Ok(Err(message)) => json!({"error":message}),
            Err(_) => json!({"error":"Falha na integração."}),
        };
        if let Some(view) = weak.upgrade() {
            let script = format!("window.nativeReply('{id}',{reply});");
            view.evaluate_javascript(&script, None, None, None::<&gio::Cancellable>, |_| {});
        }
    });
    Some("ok".into())
}
