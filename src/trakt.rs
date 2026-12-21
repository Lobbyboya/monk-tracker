use crate::library::{Library, Reply};
use serde_json::{Value, json};
use std::{
    io::Write,
    process::{Command, Stdio},
    sync::Mutex,
    time::{Duration, Instant},
};

const AUTH: &str = "https://auth.trakt.tv/oauth";
const API: &str = "https://api.trakt.tv/sync";
const NETWORK: &str = "Falha de conexão com o Trakt. Verifique sua internet e tente novamente.";
const INVALID: &str = "Resposta do Trakt incompleta ou inválida.";
const EXPIRED: &str = "A autorização expirou. Vincule sua conta novamente.";
const KEYRING: &str =
    "Não foi possível acessar o chaveiro do sistema. Desbloqueie-o e tente novamente.";
const SERVICE: [&str; 4] = ["application", "monk-tracker", "provider", "trakt"];

type Response = ureq::http::Response<ureq::Body>;

struct Pending {
    client: String,
    code: String,
    deadline: Instant,
    next: Instant,
    interval: u64,
}
static SESSION: Mutex<Option<Pending>> = Mutex::new(None);
static SYNC: Mutex<()> = Mutex::new(());

fn agent() -> ureq::Agent {
    ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(30)))
        .http_status_as_error(false)
        .max_redirects(0)
        .user_agent(concat!("MonkTracker/", env!("CARGO_PKG_VERSION")))
        .build()
        .into()
}
fn read(res: &mut Response) -> Reply {
    res.body_mut()
        .with_config()
        .limit(24 * 1024 * 1024)
        .read_json()
        .map_err(|_| INVALID.into())
}
fn auth(client: &str, path: &str, body: Value) -> Result<Response, String> {
    agent()
        .post(format!("{AUTH}/{path}"))
        .header("trakt-api-key", client)
        .header("trakt-api-version", "2")
        .send_json(body)
        .map_err(|_| NETWORK.into())
}
fn error(status: u16) -> String {
    match status {
        401 => EXPIRED.to_string(),
        403 => "O Trakt negou o acesso. Confira o Client ID e a conta autorizada.".into(),
        429 => "Limite de consultas do Trakt atingido. Tente mais tarde.".into(),
        400 | 404 => "O Trakt recusou a solicitação. Verifique o Client ID.".into(),
        _ => format!("O Trakt respondeu com erro HTTP {status}. Tente novamente mais tarde."),
    }
}
fn field<'a>(data: &'a Value, key: &str) -> Result<&'a str, String> {
    data[key]
        .as_str()
        .filter(|s| !s.is_empty())
        .ok_or_else(|| INVALID.into())
}
fn valid_client(id: &str) -> bool {
    (10..=128).contains(&id.len())
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}
fn store(client: &str, tokens: &Value) -> Reply {
    let access = field(tokens, "access_token")?;
    let refresh = field(tokens, "refresh_token")?;
    let value = json!({"client":client,"access":access,"refresh":refresh});
    let mut child = Command::new("secret-tool")
        .args(["store", "--label=Monk Tracker · Trakt"])
        .args(SERVICE)
        .stdin(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| KEYRING)?;
    child
        .stdin
        .take()
        .ok_or(KEYRING)?
        .write_all(value.to_string().as_bytes())
        .map_err(|_| KEYRING)?;
    if !child.wait().map_err(|_| KEYRING)?.success() {
        return Err(KEYRING.into());
    }
    Ok(value)
}
fn load() -> Reply {
    let out = Command::new("secret-tool")
        .arg("lookup")
        .args(SERVICE)
        .output()
        .map_err(|_| KEYRING)?;
    if !out.status.success() || out.stdout.is_empty() {
        return Err("Vincule o Trakt primeiro ou desbloqueie o chaveiro do sistema.".into());
    }
    serde_json::from_slice(&out.stdout).map_err(|_| KEYRING.into())
}
fn disconnect() -> Reply {
    let login = load()?;
    let client = field(&login, "client")?;
    let revoked = auth(
        client,
        "revoke",
        json!({"client_id":client,"token":field(&login,"access")?}),
    )
    .is_ok_and(|r| r.status().is_success());
    if !Command::new("secret-tool")
        .arg("clear")
        .args(SERVICE)
        .status()
        .map_err(|_| KEYRING)?
        .success()
    {
        return Err(KEYRING.into());
    }
    Ok(json!({"revoked":revoked}))
}
fn begin(client: &str) -> Reply {
    if !valid_client(client) {
        return Err("Informe o Client ID do seu aplicativo Trakt.".into());
    }
    let mut res = auth(client, "device/code", json!({"client_id":client}))?;
    if !res.status().is_success() {
        return Err(error(res.status().as_u16()));
    }
    let body = read(&mut res)?;
    let verification = field(&body, "verification_url")?;
    if !matches!(
        verification.trim_end_matches('/'),
        "https://auth.trakt.tv/activate" | "https://trakt.tv/activate"
    ) {
        return Err(INVALID.into());
    }
    let interval = body["interval"].as_u64().unwrap_or(5).max(1);
    let lifetime = body["expires_in"].as_u64().unwrap_or(0);
    if lifetime > 3600 || lifetime <= interval {
        return Err(INVALID.into());
    }
    let code = field(&body, "user_code")?;
    let now = Instant::now();
    *SESSION.lock().map_err(|_| EXPIRED)? = Some(Pending {
        client: client.into(),
        code: field(&body, "device_code")?.into(),
        deadline: now + Duration::from_secs(lifetime),
        next: now + Duration::from_secs(interval),
        interval,
    });
    Ok(json!({"code":code,"url":verification,"wait":interval,"expires":lifetime}))
}
fn poll() -> Reply {
    let mut guard = SESSION.lock().map_err(|_| EXPIRED)?;
    let p = guard.as_mut().ok_or(EXPIRED)?;
    let now = Instant::now();
    if now >= p.deadline {
        *guard = None;
        return Err(EXPIRED.into());
    }
    if now < p.next {
        return Ok(json!({"wait":(p.next-now).as_secs()+1}));
    }
    p.next = now + Duration::from_secs(p.interval);
    let mut res = auth(
        &p.client,
        "device/token",
        json!({"client_id":p.client,"code":p.code}),
    )?;
    match res.status().as_u16() {
        200 => {
            store(&p.client, &read(&mut res)?)?;
            *guard = None;
            Ok(json!({"connected":true}))
        }
        400 | 429 => {
            if res.status().as_u16() == 429 {
                p.interval += 5;
            }
            p.next = Instant::now() + Duration::from_secs(p.interval);
            Ok(json!({"wait":p.interval}))
        }
        418 => Err("Você recusou a conexão no Trakt.".into()),
        404 | 409 | 410 => Err(EXPIRED.into()),
        n => Err(error(n)),
    }
}

fn refresh(login: &Value) -> Reply {
    let client = field(login, "client")?;
    let mut res = auth(
        client,
        "token",
        json!({"client_id":client,"refresh_token":field(login,"refresh")?,
        "grant_type":"refresh_token","redirect_uri":"urn:ietf:wg:oauth:2.0:oob"}),
    )?;
    match res.status().as_u16() {
        200 => store(client, &read(&mut res)?),
        400 | 401 => Err(EXPIRED.into()),
        n => Err(error(n)),
    }
}

fn download(http: &ureq::Agent, url: &str, login: &Value) -> Result<Response, String> {
    http.get(url)
        .header("Content-Type", "application/json")
        .header("trakt-api-version", "2")
        .header("trakt-api-key", field(login, "client")?)
        .header(
            "Authorization",
            format!("Bearer {}", field(login, "access")?),
        )
        .call()
        .map_err(|_| NETWORK.into())
}
fn sync() -> Reply {
    let mut login = load()?;
    let mut refreshed = false;
    let http = agent();
    let mut library = Library::default();
    for (path, watched, extended) in [
        ("watched/movies", true, "full"),
        ("watched/shows", true, "full,progress"),
        ("watchlist/movies", false, "full"),
        ("watchlist/shows", false, "full"),
    ] {
        for page in 1..=200 {
            let url = format!("{API}/{path}?extended={extended}&page={page}&limit=100");
            let mut res = download(&http, &url, &login)?;
            if res.status().as_u16() == 401 && !refreshed {
                login = refresh(&login)?;
                refreshed = true;
                res = download(&http, &url, &login)?;
            }
            if !res.status().is_success() {
                return Err(error(res.status().as_u16()));
            }
            let pages = res
                .headers()
                .get("x-pagination-page-count")
                .and_then(|v| v.to_str().ok())
                .and_then(|s| s.parse::<usize>().ok())
                .unwrap_or(1);
            if pages > 200 {
                return Err("Lista muito extensa. Importe um JSON por vez.".into());
            }
            let rows = read(&mut res)?;
            for row in rows.as_array().ok_or(INVALID)? {
                library.add(row, watched);
            }
            if page >= pages {
                break;
            }
        }
    }
    library.finish()
}

pub fn handle(request: &Value) -> Reply {
    let _lock = SYNC
        .try_lock()
        .map_err(|_| "Aguarde a consulta atual do Trakt.")?;
    match request["action"].as_str() {
        Some("begin") => begin(field(request, "client")?),
        Some("poll") => poll(),
        Some("sync") => sync(),
        Some("disconnect") => disconnect(),
        _ => Err("Ação inválida.".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn validates_client_and_never_polls_without_device() {
        assert!(valid_client(&"d".repeat(64)));
        assert!(!valid_client("abc\nInvalid: yes"));
        assert!(poll().is_err());
        assert!(handle(&json!({"action":"begin","client":"abc"})).is_err());
    }
}
