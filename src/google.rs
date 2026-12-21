//! Leitura do Google Agenda: OAuth de app para computador com PKCE, segredos no
//! chaveiro do sistema e eventos já convertidos para o fuso local.
//!
//! Nenhum token, código ou segredo do cliente sai deste módulo.

use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use chrono::{DateTime, Days, Local, NaiveDate, NaiveTime, TimeZone, Utc};
use gtk::{gio, glib, prelude::*};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    collections::HashSet,
    env, fs,
    io::{ErrorKind, Read, Write},
    net::{Ipv4Addr, TcpListener, TcpStream},
    os::unix::fs::{DirBuilderExt, OpenOptionsExt},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{
        atomic::{AtomicU64, Ordering},
        mpsc,
    },
    thread,
    time::{Duration, Instant},
};
use url::Url;

type Reply<T = Value> = Result<T, String>;

const AUTH: &str = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN: &str = "https://oauth2.googleapis.com/token";
const REVOKE: &str = "https://oauth2.googleapis.com/revoke";
const EVENTS: &str = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
const SCOPE: &str = "https://www.googleapis.com/auth/calendar.events.readonly";
const CONSOLE: &str = "https://console.cloud.google.com/apis/library/calendar-json.googleapis.com";
const KEYRING: [&str; 4] = ["service", "br.monk.tracker", "type", "google-calendar"];
const LOGIN_TIMEOUT: Duration = Duration::from_secs(300);
const OFFLINE: &str = "Não foi possível acessar o Google. Verifique sua conexão.";
const EXPIRED: &str = "A autorização do Google expirou ou foi revogada. Conecte novamente.";

/// Cada tentativa de conexão recebe um número. Uma nova tentativa, o cancelamento
/// ou a desconexão encerram a anterior.
static ATTEMPT: AtomicU64 = AtomicU64::new(0);

pub fn handle(request: &Value) -> Reply {
    let action = request["action"].as_str().unwrap_or_default();
    // Os testes de interface nunca tocam no chaveiro nem na conta real.
    if cfg!(feature = "smoke") {
        return match action {
            "status" => Ok(json!({"configured": false, "connected": false, "account": null})),
            _ => Err("Google Agenda indisponível durante os testes.".into()),
        };
    }
    match action {
        "status" => status(),
        "configure" => configure(),
        "console" => open_browser(CONSOLE).map(|_| json!({})),
        "connect" => connect(request["account"].as_str().unwrap_or_default().trim()),
        "cancel" => {
            ATTEMPT.fetch_add(1, Ordering::SeqCst);
            Ok(json!({}))
        }
        "events" => events(parse_date(&request["from"])?, parse_date(&request["to"])?),
        "disconnect" => disconnect(),
        _ => Err("Ação desconhecida do Google Agenda.".into()),
    }
}

fn status() -> Reply {
    let client = Client::load()?;
    let login = if client.is_some() {
        Login::load()?
    } else {
        None
    };
    let hint = fs::read_to_string(client_path()?.with_file_name("calendar-account"))
        .ok()
        .map(|s| s.trim().to_owned())
        .filter(|s| valid_account(s));
    let connected = matches!((&client, &login), (Some(c), Some(l)) if c.id == l.client);
    Ok(json!({
        "configured": client.is_some(),
        "connected": connected,
        "account": login.filter(|_| connected).map(|l| l.account).or(hint),
    }))
}

// ---------------------------------------------------------------- Cliente OAuth

struct Client {
    id: String,
    secret: Option<String>,
}

impl Client {
    fn parse(raw: &str) -> Reply<Self> {
        let data: Value = serde_json::from_str(raw.trim_start_matches('\u{feff}'))
            .map_err(|_| "O arquivo do cliente OAuth não é um JSON válido.")?;
        if data["web"].is_object() {
            return Err("Esse cliente é do tipo Web. Crie um do tipo App para computador.".into());
        }
        let text = |key: &str| {
            let value = data["installed"][key].as_str().unwrap_or_default().trim();
            (!value.is_empty()).then(|| value.to_owned())
        };
        let id = text("client_id")
            .filter(|id| id.ends_with(".apps.googleusercontent.com"))
            .ok_or("Selecione o JSON de um cliente OAuth do tipo App para computador.")?;
        Ok(Self {
            id,
            secret: text("client_secret"),
        })
    }

    fn load() -> Reply<Option<Self>> {
        match fs::read_to_string(client_path()?) {
            Ok(raw) => Self::parse(&raw).map(Some),
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
            Err(_) => Err("Não foi possível ler ~/.config/monk-tracker/google-client.json.".into()),
        }
    }

    fn save(&self, path: &Path) -> std::io::Result<()> {
        if let Some(dir) = path.parent() {
            fs::DirBuilder::new()
                .recursive(true)
                .mode(0o700)
                .create(dir)?;
        }
        let tmp = path.with_extension("tmp");
        // Recria o temporário para que a permissão restrita sempre se aplique.
        let _ = fs::remove_file(&tmp);
        let mut file = fs::OpenOptions::new()
            .create_new(true)
            .write(true)
            .mode(0o600)
            .open(&tmp)?;
        let data = json!({"installed": {"client_id": self.id, "client_secret": self.secret}});
        file.write_all(data.to_string().as_bytes())?;
        file.sync_all()?;
        fs::rename(tmp, path)
    }

    fn form<'a>(&'a self, mut fields: Vec<(&'a str, &'a str)>) -> Vec<(&'a str, &'a str)> {
        fields.push(("client_id", &self.id));
        if let Some(secret) = &self.secret {
            fields.push(("client_secret", secret));
        }
        fields
    }
}

fn client_path() -> Reply<PathBuf> {
    env::var_os("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .or_else(|| env::var_os("HOME").map(|home| PathBuf::from(home).join(".config")))
        .map(|base| base.join("monk-tracker/google-client.json"))
        .ok_or_else(|| "Pasta de configuração indisponível.".into())
}

fn configure() -> Reply {
    let Some(path) = pick_file()? else {
        return Ok(json!({"cancelled": true}));
    };
    let unreadable = |_| "Não foi possível ler o arquivo selecionado.".to_owned();
    if fs::metadata(&path).map_err(unreadable)?.len() > 65536 {
        return Err("O arquivo selecionado é grande demais para um cliente OAuth.".into());
    }
    Client::parse(&fs::read_to_string(&path).map_err(unreadable)?)?
        .save(&client_path()?)
        .map_err(|_| "Não foi possível salvar o cliente OAuth.")?;
    status()
}

/// Mostra o seletor na thread da interface e espera a escolha na thread atual.
fn pick_file() -> Reply<Option<PathBuf>> {
    let (send, receive) = mpsc::channel();
    glib::MainContext::default().invoke(move || {
        let parent = gio::Application::default()
            .and_downcast::<gtk::Application>()
            .and_then(|app| app.active_window());
        let dialog = gtk::FileChooserNative::new(
            Some("Cliente OAuth do Google"),
            parent.as_ref(),
            gtk::FileChooserAction::Open,
            Some("Selecionar"),
            Some("Cancelar"),
        );
        let filter = gtk::FileFilter::new();
        filter.set_name(Some("Arquivos JSON"));
        filter.add_pattern("*.json");
        dialog.add_filter(filter);
        let accepted = dialog.run() == gtk::ResponseType::Accept;
        let _ = send.send(dialog.filename().filter(|_| accepted));
        dialog.destroy();
    });
    receive
        .recv()
        .map_err(|_| "Não foi possível abrir o seletor de arquivos.".into())
}

// -------------------------------------------------------------------- Chaveiro

struct Login {
    account: String,
    client: String,
    refresh: String,
}

impl Login {
    fn load() -> Reply<Option<Self>> {
        let Some(raw) = secret_tool("lookup", None)? else {
            return Ok(None);
        };
        let data: Value = serde_json::from_str(&raw).unwrap_or_default();
        let text = |key: &str| data[key].as_str().map(str::to_owned);
        Ok((|| {
            Some(Self {
                account: text("account")?,
                client: text("client_id")?,
                refresh: text("refresh_token")?,
            })
        })())
    }

    fn save(&self) -> Reply<()> {
        let data = json!({
            "account": self.account,
            "client_id": self.client,
            "refresh_token": self.refresh,
        });
        secret_tool("store", Some(&data.to_string())).map(|_| ())
    }
}

/// O segredo entra pela entrada padrão, nunca pelos argumentos do processo.
/// Devolve `None` quando a consulta não encontra nada.
fn secret_tool(action: &str, input: Option<&str>) -> Reply<Option<String>> {
    const FAILED: &str =
        "Não foi possível usar o chaveiro do sistema. Verifique se está desbloqueado.";
    let mut command = Command::new("secret-tool");
    command.arg(action);
    if action == "store" {
        command.arg("--label=Monk Tracker · Google Agenda");
    }
    let mut child = command
        .args(KEYRING)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| match e.kind() {
            ErrorKind::NotFound => "Instale o libsecret (secret-tool) para guardar a conexão.",
            _ => FAILED,
        })?;
    let written = match (child.stdin.take(), input) {
        (Some(mut pipe), Some(text)) => pipe.write_all(text.as_bytes()).is_ok(),
        _ => input.is_none(),
    };
    // O chaveiro pode pedir a senha de desbloqueio, então a espera é longa.
    let deadline = Instant::now() + Duration::from_secs(90);
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if Instant::now() < deadline => thread::sleep(Duration::from_millis(15)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(FAILED.into());
            }
        }
    }
    let output = child.wait_with_output().map_err(|_| FAILED)?;
    if output.status.success() && written {
        return Ok(Some(String::from_utf8_lossy(&output.stdout).into_owned()));
    }
    // Sem resultado, lookup e clear saem com código 1 e nenhuma mensagem.
    if action != "store" && output.stderr.is_empty() {
        return Ok(None);
    }
    Err(FAILED.into())
}

// ----------------------------------------------------------------------- OAuth

fn valid_account(account: &str) -> bool {
    account.len() <= 254 && !account.contains(char::is_whitespace) && account.contains('@')
}

fn connect(account: &str) -> Reply {
    if !valid_account(account) {
        return Err("Informe o e-mail da conta Google.".into());
    }
    let client = Client::load()?.ok_or("Selecione primeiro o JSON do cliente OAuth.")?;
    let ticket = ATTEMPT.fetch_add(1, Ordering::SeqCst) + 1;
    let current = || {
        if ATTEMPT.load(Ordering::SeqCst) == ticket {
            Ok(())
        } else {
            Err("Conexão cancelada.".to_owned())
        }
    };

    let (verifier, state) = (random()?, random()?);
    let failed = |_| "Não foi possível preparar o retorno da autorização.".to_owned();
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).map_err(failed)?;
    let port = listener.local_addr().map_err(failed)?.port();
    let redirect = format!("http://127.0.0.1:{port}");
    open_browser(auth_url(&client.id, &redirect, &state, &verifier, account).as_str())?;
    let code = wait_code(&listener, &state, Instant::now() + LOGIN_TIMEOUT, &current)?;
    drop(listener);

    let (status, reply) = post(
        TOKEN,
        client.form(vec![
            ("grant_type", "authorization_code"),
            ("code", &code),
            ("code_verifier", &verifier),
            ("redirect_uri", &redirect),
        ]),
    )?;
    if status != 200 {
        return Err(token_error(&reply));
    }
    let refresh = reply["refresh_token"].as_str().unwrap_or_default();
    let checked = check_grant(&reply, &client.id, account)
        .and_then(|email| current().map(|_| email))
        .and_then(|email| {
            Login {
                account: email.clone(),
                client: client.id.clone(),
                refresh: refresh.to_owned(),
            }
            .save()
            .map(|_| email)
        });
    match checked {
        Ok(email) => Ok(json!({"configured": true, "connected": true, "account": email})),
        Err(error) => {
            // Não deixa para trás uma permissão que o app não vai usar.
            let token = reply["access_token"].as_str().unwrap_or(refresh);
            let _ = post(REVOKE, vec![("token", token)]);
            Err(error)
        }
    }
}

fn random() -> Reply<String> {
    let mut bytes = [0; 32];
    getrandom::fill(&mut bytes).map_err(|_| "Gerador aleatório indisponível.")?;
    Ok(URL_SAFE_NO_PAD.encode(bytes))
}

fn challenge(verifier: &str) -> String {
    URL_SAFE_NO_PAD.encode(Sha256::digest(verifier))
}

fn auth_url(client: &str, redirect: &str, state: &str, verifier: &str, account: &str) -> Url {
    let scope = format!("openid email {SCOPE}");
    let mut url = Url::parse(AUTH).expect("endereço fixo");
    url.query_pairs_mut().extend_pairs([
        ("client_id", client),
        ("redirect_uri", redirect),
        ("response_type", "code"),
        ("scope", &scope),
        ("state", state),
        ("code_challenge", &challenge(verifier)),
        ("code_challenge_method", "S256"),
        ("access_type", "offline"),
        ("prompt", "consent"),
        ("login_hint", account),
    ]);
    url
}

fn open_browser(url: &str) -> Reply<()> {
    let mut child = Command::new("xdg-open")
        .arg(url)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| "Não foi possível abrir o navegador.")?;
    // O xdg-open pode viver tanto quanto o navegador.
    thread::spawn(move || child.wait());
    Ok(())
}

/// Espera o retorno do navegador. Só uma requisição com o `state` correto encerra a
/// espera, portanto outras páginas ou processos não conseguem interferir.
fn wait_code(
    listener: &TcpListener,
    state: &str,
    deadline: Instant,
    current: &dyn Fn() -> Reply<()>,
) -> Reply<String> {
    const FAILED: &str = "O retorno da autorização foi interrompido.";
    listener.set_nonblocking(true).map_err(|_| FAILED)?;
    loop {
        current()?;
        if Instant::now() >= deadline {
            return Err("O tempo para autorizar no navegador terminou. Tente novamente.".into());
        }
        let mut stream = match listener.accept() {
            Ok((stream, _)) => stream,
            Err(e) if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::Interrupted) => {
                thread::sleep(Duration::from_millis(80));
                continue;
            }
            Err(_) => return Err(FAILED.into()),
        };
        let Some(result) = read_target(&mut stream).and_then(|t| parse_callback(&t, state)) else {
            respond(&mut stream, "404 Not Found", "Página não encontrada.");
            continue;
        };
        let message = match &result {
            Ok(_) => "Autorização recebida. Volte ao Monk Tracker para concluir.",
            Err(_) => "Autorização não concedida. Você pode fechar esta página.",
        };
        respond(&mut stream, "200 OK", message);
        return result;
    }
}

fn read_target(stream: &mut TcpStream) -> Option<String> {
    stream.set_nonblocking(false).ok()?;
    let deadline = Instant::now() + Duration::from_secs(2);
    let mut data = Vec::new();
    let mut chunk = [0; 2048];
    while !data.windows(4).any(|w| w == b"\r\n\r\n") {
        let left = deadline.checked_duration_since(Instant::now())?;
        stream
            .set_read_timeout(Some(left.max(Duration::from_millis(1))))
            .ok()?;
        match stream.read(&mut chunk) {
            Ok(n) if n > 0 && data.len() + n <= 16384 => data.extend_from_slice(&chunk[..n]),
            _ => return None,
        }
    }
    let text = String::from_utf8_lossy(&data);
    let mut line = text.lines().next()?.split(' ');
    (line.next()? == "GET").then(|| line.next().map(str::to_owned))?
}

/// `None` quando a requisição não pertence a esta autorização.
fn parse_callback(target: &str, state: &str) -> Option<Reply<String>> {
    let query = target.strip_prefix("/?")?;
    let field = |name: &str| {
        url::form_urlencoded::parse(query.as_bytes())
            .find(|(key, _)| key == name)
            .map(|(_, value)| value.into_owned())
            .filter(|value| !value.is_empty())
    };
    if field("state")? != state {
        return None;
    }
    if let Some(error) = field("error") {
        return Some(Err(match error.as_str() {
            "access_denied" => "Acesso não autorizado no Google.".into(),
            _ => "O Google recusou a autorização. Confira o cliente OAuth.".into(),
        }));
    }
    field("code").map(Ok)
}

fn respond(stream: &mut TcpStream, status: &str, message: &str) {
    let body = format!(
        "<!doctype html><html lang=\"pt-BR\"><meta charset=\"utf-8\"><title>Monk Tracker</title>\
         <body style=\"font:18px sans-serif;text-align:center;padding:15vh 24px;color:#111216\">\
         <h1>Monk Tracker</h1><p>{message}</p></body></html>"
    );
    let _ = stream.set_write_timeout(Some(Duration::from_secs(2)));
    let _ = write!(
        stream,
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\n\
         Cache-Control: no-store\r\nReferrer-Policy: no-referrer\r\n\
         Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'\r\n\
         Connection: close\r\n\r\n{body}",
        body.len()
    );
}

/// Confere permissões e identidade. O id_token veio direto do Google por TLS, caso em que
/// a documentação do OpenID Connect dispensa validar a assinatura.
fn check_grant(reply: &Value, client: &str, account: &str) -> Reply<String> {
    let scopes = reply["scope"].as_str().unwrap_or_default();
    if !scopes.split(' ').any(|scope| scope == SCOPE) {
        return Err("Marque a permissão para ver os eventos da agenda ao autorizar.".into());
    }
    if reply["refresh_token"].as_str().is_none_or(str::is_empty) {
        return Err("O Google não enviou uma autorização duradoura. Tente novamente.".into());
    }
    let email = token_email(reply["id_token"].as_str().unwrap_or_default(), client)
        .ok_or("Não foi possível confirmar a conta Google.")?;
    if !email.eq_ignore_ascii_case(account) {
        return Err(format!(
            "Você autorizou {email}, mas a conta esperada é {account}. Nada foi conectado."
        ));
    }
    Ok(email)
}

fn token_email(token: &str, client: &str) -> Option<String> {
    let payload = URL_SAFE_NO_PAD.decode(token.split('.').nth(1)?).ok()?;
    let claims: Value = serde_json::from_slice(&payload).ok()?;
    let issuer = claims["iss"].as_str()?;
    let valid = matches!(
        issuer,
        "https://accounts.google.com" | "accounts.google.com"
    ) && claims["aud"] == client
        && claims["exp"].as_i64()? > Utc::now().timestamp()
        && (claims["email_verified"] == true || claims["email_verified"] == "true");
    valid.then(|| claims["email"].as_str().map(str::to_owned))?
}

fn token_error(reply: &Value) -> String {
    match reply["error"].as_str().unwrap_or_default() {
        "invalid_grant" => EXPIRED,
        "invalid_client" | "unauthorized_client" | "deleted_client" => {
            "O cliente OAuth foi recusado. Selecione novamente o JSON do Google Cloud."
        }
        _ => "O Google não concluiu a autorização. Tente novamente.",
    }
    .into()
}

fn disconnect() -> Reply {
    ATTEMPT.fetch_add(1, Ordering::SeqCst);
    let login = Login::load()?;
    // Sem conexão, a cópia local ainda é apagada e a interface orienta a revogar.
    let revoked = login.is_none_or(|l| {
        matches!(
            post(REVOKE, vec![("token", &l.refresh)]),
            Ok((200 | 400, _))
        )
    });
    secret_tool("clear", None)?;
    Ok(json!({"revoked": revoked}))
}

// ------------------------------------------------------------------------ HTTP

fn agent() -> ureq::Agent {
    ureq::Agent::config_builder()
        .https_only(true)
        .max_redirects(0)
        .http_status_as_error(false)
        .timeout_global(Some(Duration::from_secs(30)))
        .build()
        .into()
}

fn post(url: &str, fields: Vec<(&str, &str)>) -> Reply<(u16, Value)> {
    let mut reply = agent().post(url).send_form(fields).map_err(|_| OFFLINE)?;
    let body = reply.body_mut().read_json().unwrap_or_default();
    Ok((reply.status().as_u16(), body))
}

// --------------------------------------------------------------------- Eventos

fn parse_date(value: &Value) -> Reply<NaiveDate> {
    value
        .as_str()
        .and_then(|text| NaiveDate::parse_from_str(text, "%Y-%m-%d").ok())
        .ok_or_else(|| "Período inválido.".into())
}

/// Eventos do calendário principal entre `from` e `to`, este último não incluído.
fn events(from: NaiveDate, to: NaiveDate) -> Reply {
    if !(1..=400).contains(&(to - from).num_days()) {
        return Err("Período inválido.".into());
    }
    let client = Client::load()?.ok_or("Selecione primeiro o JSON do cliente OAuth.")?;
    let login = Login::load()?
        .filter(|login| login.client == client.id)
        .ok_or("Conecte sua conta Google.")?;
    let (status, reply) = post(
        TOKEN,
        client.form(vec![
            ("grant_type", "refresh_token"),
            ("refresh_token", &login.refresh),
        ]),
    )?;
    if status != 200 {
        if reply["error"] == "invalid_grant" {
            let _ = secret_tool("clear", None);
        }
        return Err(token_error(&reply));
    }
    let access = reply["access_token"].as_str().ok_or(EXPIRED)?;
    let mut items = Vec::new();
    let mut page = None;
    for _ in 0..20 {
        let url = events_url(from, to, page.as_deref())?;
        let mut reply = agent()
            .get(url.as_str())
            .header("Authorization", format!("Bearer {access}"))
            .call()
            .map_err(|_| OFFLINE)?;
        let status = reply.status().as_u16();
        let body: Value = reply.body_mut().read_json().unwrap_or_default();
        if status != 200 {
            return Err(calendar_error(status, &body));
        }
        let rows = body["items"]
            .as_array()
            .ok_or("O Google enviou uma resposta inválida.")?;
        items.extend_from_slice(rows);
        page = body["nextPageToken"].as_str().map(str::to_owned);
        if page.is_none() {
            return Ok(json!({
                "account": login.account,
                "events": convert(&items, from, to, &Local),
            }));
        }
    }
    Err("Há eventos demais nesse período.".into())
}

fn events_url(from: NaiveDate, to: NaiveDate, page: Option<&str>) -> Reply<Url> {
    // Um dia de folga cobre diferenças entre o fuso local e o do calendário.
    let instant = |date: Option<NaiveDate>| {
        date.and_then(|d| d.and_hms_opt(0, 0, 0))
            .map(|d| d.and_utc().to_rfc3339())
            .ok_or("Período inválido.")
    };
    let min = instant(from.checked_sub_days(Days::new(1)))?;
    let max = instant(to.checked_add_days(Days::new(1)))?;
    let mut url = Url::parse(EVENTS).expect("endereço fixo");
    url.query_pairs_mut().extend_pairs([
        ("timeMin", min.as_str()),
        ("timeMax", &max),
        // Cada ocorrência de uma recorrência chega como um evento próprio.
        ("singleEvents", "true"),
        ("orderBy", "startTime"),
        ("maxResults", "2500"),
        ("maxAttendees", "1"),
        (
            "fields",
            "nextPageToken,items(id,status,summary,start,end,eventType,recurringEventId,\
             attendees(self,responseStatus))",
        ),
    ]);
    if let Some(page) = page {
        url.query_pairs_mut().append_pair("pageToken", page);
    }
    Ok(url)
}

fn calendar_error(status: u16, body: &Value) -> String {
    let reason = body["error"]["errors"][0]["reason"]
        .as_str()
        .unwrap_or_default();
    match (status, reason) {
        (403, "accessNotConfigured") => {
            "Ative a Google Calendar API no seu projeto do Google Cloud."
        }
        (429, _) | (403, "rateLimitExceeded" | "userRateLimitExceeded" | "quotaExceeded") => {
            "O Google limitou as consultas. Aguarde alguns minutos."
        }
        (401 | 403, _) => "O Google negou o acesso à agenda. Conecte novamente.",
        _ => "O Google Agenda está indisponível. Tente mais tarde.",
    }
    .into()
}

/// Um registro por evento e dia, no fuso local, sem cancelados, recusados ou repetidos.
fn convert<Z: TimeZone>(items: &[Value], from: NaiveDate, to: NaiveDate, zone: &Z) -> Vec<Value> {
    let mut seen = HashSet::new();
    let mut output = Vec::new();
    for item in items {
        let declined = item["attendees"]
            .as_array()
            .into_iter()
            .flatten()
            .any(|a| a["self"] == true && a["responseStatus"] == "declined");
        if declined || item["status"] == "cancelled" || item["eventType"] == "workingLocation" {
            continue;
        }
        let Some(id) = item["id"].as_str() else {
            continue;
        };
        let title: String = item["summary"]
            .as_str()
            .map(str::trim)
            .filter(|title| !title.is_empty())
            .unwrap_or("(Sem título)")
            .chars()
            .take(300)
            .collect();
        for (date, start, end) in days(item, from, to, zone).unwrap_or_default() {
            if seen.insert((id, date)) {
                output.push(json!({
                    "id": format!("google:{id}"),
                    "title": title,
                    "date": date.to_string(),
                    "start": start,
                    "end": end,
                    "allDay": start == "00:00" && end == "24:00",
                    "recurring": item["recurringEventId"].is_string(),
                }));
            }
        }
    }
    output
}

/// Divide o evento por dia: data, início e fim. O fim informado pelo Google não é incluído.
fn days<Z: TimeZone>(
    item: &Value,
    from: NaiveDate,
    to: NaiveDate,
    zone: &Z,
) -> Option<Vec<(NaiveDate, String, String)>> {
    let midnight = NaiveTime::MIN;
    let edge = |key: &str| {
        let value = &item[key];
        if let Some(date) = value["date"].as_str() {
            return Some(date.parse::<NaiveDate>().ok()?.and_time(midnight));
        }
        let time = DateTime::parse_from_rfc3339(value["dateTime"].as_str()?).ok()?;
        Some(time.with_timezone(zone).naive_local())
    };
    let start = edge("start")?;
    let mut end = edge("end").unwrap_or(start).max(start);
    if item["start"]["date"].is_string() && end == start {
        end = end.checked_add_days(Days::new(1))?;
    }
    let last = if end > start && end.time() == midnight {
        end.date().pred_opt()?
    } else {
        end.date()
    };
    let clock = |time: chrono::NaiveDateTime| time.format("%H:%M").to_string();
    Some(
        start
            .date()
            .max(from)
            .iter_days()
            .take_while(|day| *day <= last && *day < to)
            .map(|day| {
                let first = if day == start.date() {
                    clock(start)
                } else {
                    "00:00".into()
                };
                let until = if day == end.date() {
                    clock(end)
                } else {
                    "24:00".into()
                };
                (day, first, until)
            })
            .collect(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::FixedOffset;

    const CLIENT: &str = "1-a.apps.googleusercontent.com";

    fn date(text: &str) -> NaiveDate {
        text.parse().unwrap()
    }

    fn rows(items: Value, from: &str, to: &str) -> Vec<String> {
        let zone = FixedOffset::west_opt(3 * 3600).unwrap();
        convert(items.as_array().unwrap(), date(from), date(to), &zone)
            .iter()
            .map(|e| {
                let text = |key: &str| e[key].as_str().unwrap().to_owned();
                let day = if e["allDay"] == true { " dia" } else { "" };
                format!("{} {}-{}{day}", text("date"), text("start"), text("end"))
            })
            .collect()
    }

    fn id_token(claims: Value) -> String {
        format!("x.{}.y", URL_SAFE_NO_PAD.encode(claims.to_string()))
    }

    fn grant(email: &str) -> Value {
        json!({
            "scope": format!("openid {SCOPE}"),
            "refresh_token": "r",
            "id_token": id_token(json!({
                "iss": "https://accounts.google.com", "aud": CLIENT, "email": email,
                "email_verified": true, "exp": Utc::now().timestamp() + 60,
            })),
        })
    }

    #[test]
    fn timed_events_use_the_local_zone_and_split_at_midnight() {
        let event = |start: &str, end: &str| json!([{"id": "a", "start": {"dateTime": start}, "end": {"dateTime": end}}]);
        let list = |a, b| rows(event(a, b), "2026-03-01", "2026-04-01");
        assert_eq!(
            list("2026-03-11T01:30:00Z", "2026-03-11T02:15:00Z"),
            ["2026-03-10 22:30-23:15"]
        );
        assert_eq!(
            list("2026-03-10T22:00:00-03:00", "2026-03-12T09:00:00-03:00"),
            [
                "2026-03-10 22:00-24:00",
                "2026-03-11 00:00-24:00 dia",
                "2026-03-12 00:00-09:00"
            ]
        );
        // Terminar à meia-noite não ocupa o dia seguinte.
        assert_eq!(
            list("2026-03-10T22:00:00-03:00", "2026-03-11T00:00:00-03:00"),
            ["2026-03-10 22:00-24:00"]
        );
        assert_eq!(
            list("2026-03-10T00:00:00-03:00", "2026-03-10T00:00:00-03:00"),
            ["2026-03-10 00:00-00:00"]
        );
    }

    #[test]
    fn all_day_end_is_exclusive_and_range_is_clipped() {
        let event =
            json!([{"id": "a", "start": {"date": "2026-02-27"}, "end": {"date": "2026-03-03"}}]);
        assert_eq!(
            rows(event.clone(), "2026-03-01", "2026-04-01"),
            ["2026-03-01 00:00-24:00 dia", "2026-03-02 00:00-24:00 dia"]
        );
        assert_eq!(
            rows(event, "2026-02-01", "2026-02-28"),
            ["2026-02-27 00:00-24:00 dia"]
        );
    }

    #[test]
    fn recurrences_stay_and_noise_is_dropped() {
        let on = |id: &str, day: &str| json!({"id": id, "recurringEventId": "s", "start": {"date": day}, "end": {"date": day}});
        let mut declined = on("d", "2026-03-04");
        declined["attendees"] = json!([{"self": true, "responseStatus": "declined"}]);
        let mut cancelled = on("c", "2026-03-04");
        cancelled["status"] = json!("cancelled");
        let mut place = on("w", "2026-03-04");
        place["eventType"] = json!("workingLocation");
        let items = [
            on("s_1", "2026-03-02"),
            on("s_2", "2026-03-09"),
            on("s_2", "2026-03-09"),
            declined,
            cancelled,
            place,
            json!({"id": "sem início"}),
        ];
        let list = convert(&items, date("2026-03-01"), date("2026-04-01"), &Utc);
        assert_eq!(list.len(), 2);
        assert_eq!(list[0]["recurring"], true);
        assert_eq!(list[0]["title"], "(Sem título)");
        assert_eq!(list[1]["id"], "google:s_2");
    }

    #[test]
    fn authorization_url_has_pkce_and_read_only_scope() {
        // Vetor do apêndice B da RFC 7636.
        assert_eq!(
            challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
            "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
        );
        let url = auth_url(
            CLIENT,
            "http://127.0.0.1:9",
            "estado",
            "segredo",
            "a+b@x.com",
        );
        assert!(!url.as_str().contains("segredo"));
        let get = |name: &str| {
            let pair = url.query_pairs().find(|(key, _)| key == name);
            pair.unwrap().1.into_owned()
        };
        assert_eq!(get("code_challenge_method"), "S256");
        assert_eq!(get("scope"), format!("openid email {SCOPE}"));
        assert_eq!(get("login_hint"), "a+b@x.com");
        assert_eq!(random().unwrap().len(), 43);
        assert_ne!(random().unwrap(), random().unwrap());
    }

    #[test]
    fn callback_requires_the_exact_state() {
        assert_eq!(
            parse_callback("/?state=s&code=4%2Fa", "s"),
            Some(Ok("4/a".into()))
        );
        for other in [
            "/?state=x&code=1",
            "/?code=1",
            "/favicon.ico",
            "/?state=s",
            "/x?state=s&code=1",
        ] {
            assert_eq!(parse_callback(other, "s"), None, "{other}");
        }
        assert!(
            parse_callback("/?error=access_denied&state=s", "s")
                .unwrap()
                .is_err()
        );
        assert!(parse_callback("/?error=access_denied&state=x", "s").is_none());
    }

    #[test]
    fn listener_ignores_strangers_until_the_real_callback() {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let address = listener.local_addr().unwrap();
        let browser = thread::spawn(move || {
            let get = |path: &str| {
                let mut stream = TcpStream::connect(address).unwrap();
                write!(stream, "GET {path} HTTP/1.1\r\nHost: x\r\n\r\n").unwrap();
                let mut reply = String::new();
                stream.read_to_string(&mut reply).unwrap();
                reply
            };
            drop(TcpStream::connect(address).unwrap());
            assert!(get("/?state=falso&code=1").starts_with("HTTP/1.1 404"));
            assert!(get("/?state=s&code=certo").starts_with("HTTP/1.1 200"));
        });
        let deadline = Instant::now() + Duration::from_secs(10);
        assert_eq!(
            wait_code(&listener, "s", deadline, &|| Ok(())).unwrap(),
            "certo"
        );
        browser.join().unwrap();
        assert!(wait_code(&listener, "s", Instant::now(), &|| Ok(())).is_err());
        assert_eq!(
            wait_code(&listener, "s", deadline, &|| Err("fim".into())),
            Err("fim".into())
        );
    }

    #[test]
    fn only_the_expected_account_is_accepted() {
        assert_eq!(
            check_grant(&grant("eu@x.com"), CLIENT, "Eu@x.com").unwrap(),
            "eu@x.com"
        );
        assert!(check_grant(&grant("outra@x.com"), CLIENT, "eu@x.com").is_err());
        assert!(check_grant(&grant("eu@x.com"), "outro", "eu@x.com").is_err());
        for key in ["scope", "refresh_token", "id_token"] {
            let mut reply = grant("eu@x.com");
            reply[key] = json!("");
            assert!(check_grant(&reply, CLIENT, "eu@x.com").is_err(), "{key}");
        }
    }

    #[test]
    fn client_file_must_be_a_desktop_client() {
        let raw = json!({"installed": {"client_id": CLIENT, "client_secret": "s"}}).to_string();
        let client = Client::parse(&raw).unwrap();
        assert_eq!(
            (client.id.as_str(), client.secret.as_deref()),
            (CLIENT, Some("s"))
        );
        for bad in [
            "",
            "{}",
            r#"{"web":{"client_id":"1-a.apps.googleusercontent.com"}}"#,
            r#"{"installed":{"client_id":"x"}}"#,
        ] {
            assert!(Client::parse(bad).is_err());
        }
        let dir = env::temp_dir().join(format!("ritmo-google-{}", std::process::id()));
        let path = dir.join("google-client.json");
        client.save(&path).unwrap();
        client.save(&path).unwrap();
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(
            fs::metadata(&path).unwrap().permissions().mode() & 0o777,
            0o600
        );
        assert!(Client::parse(&fs::read_to_string(&path).unwrap()).is_ok());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn events_url_encodes_the_period() {
        let url = events_url(date("2026-03-02"), date("2026-03-09"), Some("p+1")).unwrap();
        let get = |name: &str| {
            let pair = url.query_pairs().find(|(key, _)| key == name);
            pair.unwrap().1.into_owned()
        };
        assert_eq!(get("timeMin"), "2026-03-01T00:00:00+00:00");
        assert_eq!(get("timeMax"), "2026-03-10T00:00:00+00:00");
        assert_eq!(get("singleEvents"), "true");
        assert_eq!(get("pageToken"), "p+1");
        assert!(url.as_str().contains("%2B00%3A00"));
    }
}
