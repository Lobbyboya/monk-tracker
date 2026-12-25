use serde_json::Value;
use std::{
    env,
    fs::{self, File, OpenOptions},
    io::{self, Write},
    os::unix::fs::{DirBuilderExt, OpenOptionsExt},
    path::{Path, PathBuf},
};
use chrono::Local;
use serde_json::json;

pub struct Store {
    path: PathBuf,
    _lock: File,
}

fn invalid(msg: &str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, msg)
}

fn validate(raw: &str) -> io::Result<()> {
    let data: Value = serde_json::from_str(raw)?;
    if data["version"] != 1 || !matches!(data["active"].as_str(), Some("demo" | "personal")) {
        return Err(invalid("Formato de dados desconhecido."));
    }
    for key in ["demo", "personal"] {
        let profile = &data[key];
        if !profile["name"].is_string()
            || ![
                "habits", "tasks", "events", "expenses", "media", "goals", "entries",
            ]
            .iter()
            .all(|&k| profile[k].is_array())
        {
            return Err(invalid("Perfil incompleto."));
        }
    }
    Ok(())
}

fn valid_backup_name(name: &str) -> bool {
    let bytes = name.as_bytes();
    (name.starts_with("dados-") && name.ends_with(".json") && bytes.len() == 20)
        || (name.starts_with("antes-de-restaurar-") && name.ends_with(".json") && bytes.len() == 39)
}

fn atomic_copy(source: &Path, target: &Path) -> io::Result<()> {
    let tmp = target.with_extension("tmp");
    fs::copy(source, &tmp)?;
    let result = fs::rename(&tmp, target);
    if result.is_err() { let _ = fs::remove_file(&tmp); }
    result
}

impl Store {
    pub fn open() -> io::Result<Self> {
        let base = env::var_os("XDG_DATA_HOME")
            .map(PathBuf::from)
            .filter(|p| p.is_absolute())
            .or_else(|| env::var_os("HOME").map(|home| PathBuf::from(home).join(".local/share")))
            .ok_or_else(|| invalid("Pasta de dados indisponível."))?;
        Self::at(base.join("ritmo"))
    }

    fn at(path: PathBuf) -> io::Result<Self> {
        fs::DirBuilder::new()
            .recursive(true)
            .mode(0o700)
            .create(&path)?;
        let lock = OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .mode(0o600)
            .open(path.join("app.lock"))?;
        lock.try_lock()
            .map_err(|_| invalid("O Monk Tracker já está aberto."))?;
        let backups = path.join("backups");
        if let Err(e) = fs::DirBuilder::new().mode(0o700).create(&backups) {
            if e.kind() != io::ErrorKind::AlreadyExists { eprintln!("Não foi possível preparar backups: {e}"); }
        }
        Ok(Self { path, _lock: lock })
    }

    pub fn load(&self) -> io::Result<String> {
        match fs::read_to_string(self.path.join("dados.json")) {
            Ok(raw) => {
                validate(&raw)?;
                Ok(raw)
            }
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok("null".into()),
            Err(e) => Err(e),
        }
    }

    pub fn save(&self, raw: &str) -> io::Result<()> {
        validate(raw)?;
        self.backup_for_day(&Local::now().format("%Y-%m-%d").to_string());
        let tmp = self.path.join("dados.tmp");
        let mut file = OpenOptions::new()
            .create(true)
            .truncate(true)
            .write(true)
            .mode(0o600)
            .open(&tmp)?;
        file.write_all(raw.as_bytes())?;
        file.sync_all()?;
        fs::rename(tmp, self.path.join("dados.json"))?;
        File::open(&self.path)?.sync_all()
    }

    fn backup_for_day(&self, day: &str) {
        let source = self.path.join("dados.json");
        let target = self.path.join("backups").join(format!("dados-{day}.json"));
        if !source.exists() || target.exists() { return; }
        if let Err(e) = atomic_copy(&source, &target) { eprintln!("Não foi possível criar backup: {e}"); return; }
        let mut files: Vec<_> = fs::read_dir(self.path.join("backups")).into_iter().flatten()
            .flatten().filter_map(|e| {
                let n = e.file_name().to_string_lossy().into_owned();
                (n.starts_with("dados-") && n.ends_with(".json") && n.len() == 20).then_some((n, e.path()))
            }).collect();
        files.sort_by(|a,b| a.0.cmp(&b.0));
        for (_, path) in files.into_iter().rev().skip(30) { if let Err(e)=fs::remove_file(path) { eprintln!("Não foi possível remover backup antigo: {e}"); } }
    }

    pub fn backups(&self) -> io::Result<Vec<serde_json::Value>> {
        let personal = fs::read_to_string(self.path.join("dados.json")).ok().and_then(|s| serde_json::from_str::<Value>(&s).ok())
            .and_then(|v| v["personal"]["name"].as_str().map(str::to_owned));
        let mut result = Vec::new();
        for entry in fs::read_dir(self.path.join("backups"))? {
            let entry = entry?; let name = entry.file_name().to_string_lossy().into_owned();
            if !valid_backup_name(&name) || !name.starts_with("dados-") { continue; }
            let meta = entry.metadata()?;
            result.push(json!({"nome":name, "data":name[6..16], "tamanho":meta.len(), "perfil":personal}));
        }
        result.sort_by(|a,b| b["nome"].as_str().cmp(&a["nome"].as_str()));
        Ok(result)
    }

    pub fn restore(&self, name: &str) -> io::Result<()> {
        if !valid_backup_name(name) || !name.starts_with("dados-") { return Err(invalid("Nome de backup inválido.")); }
        let source = self.path.join("backups").join(name);
        let raw = fs::read_to_string(&source)?; validate(&raw)?;
        let current = self.path.join("dados.json");
        if current.exists() { let stamp=Local::now().format("%Y%m%d-%H%M%S"); atomic_copy(&current, &self.path.join("backups").join(format!("antes-de-restaurar-{stamp}.json")))?; }
        let tmp = self.path.join("dados.restore.tmp"); fs::write(&tmp, raw)?; fs::rename(tmp, current)?; Ok(())
    }

    pub fn export(&self) -> io::Result<String> {
        let dir = env::var_os("XDG_DOWNLOAD_DIR").map(PathBuf::from).filter(|p| p.is_absolute())
            .or_else(|| env::var_os("HOME").map(|h| PathBuf::from(h).join("Downloads"))).ok_or_else(|| invalid("Pasta de downloads indisponível."))?;
        fs::create_dir_all(&dir)?; let target=dir.join(format!("monk-tracker-{}.json", Local::now().format("%Y%m%d-%H%M")));
        atomic_copy(&self.path.join("dados.json"), &target)?; Ok(target.to_string_lossy().into_owned())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn round_trip_and_reject_bad_writes() {
        let dir = env::temp_dir().join(format!("ritmo-test-{}", std::process::id()));
        let store = Store::at(dir.clone()).unwrap();
        assert!(Store::at(dir.clone()).is_err());
        assert_eq!(store.load().unwrap(), "null");
        let p = json!({"name":"Ação 🪴","habits":[],"tasks":[],"events":[],"expenses":[],"media":[],"goals":[],"entries":[]});
        let original = json!({"version":1,"active":"demo","demo":p,"personal":p}).to_string();
        store.save(&original).unwrap();
        for bad in ["", "null", "{}", "{invalid"] {
            assert!(store.save(bad).is_err());
        }
        drop(store);
        assert_eq!(Store::at(dir.clone()).unwrap().load().unwrap(), original);
        fs::remove_dir_all(dir).unwrap();
    }
}
