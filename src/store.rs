use serde_json::Value;
use std::{
    env,
    fs::{self, File, OpenOptions},
    io::{self, Write},
    os::unix::fs::{DirBuilderExt, OpenOptionsExt},
    path::PathBuf,
};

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
