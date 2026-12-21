use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};

pub type Reply = Result<Value, String>;
const LIMIT: usize = 20000;

fn text(v: &Value) -> &str {
    v.as_str().unwrap_or_default().trim()
}

fn number(v: &Value) -> u64 {
    v.as_u64().or_else(|| text(v).parse().ok()).unwrap_or(0)
}

fn finish(items: Vec<Value>, skipped: usize) -> Reply {
    if items.len() > LIMIT {
        return Err("Selecione até 20 mil títulos por importação.".into());
    }
    if items.is_empty() && skipped > 0 {
        return Err("Nenhum título reconhecido. Verifique a origem e o formato do arquivo.".into());
    }
    Ok(json!({"items":items,"skipped":skipped}))
}

pub fn goodreads(raw: &str) -> Reply {
    let mut reader = csv::ReaderBuilder::new()
        .trim(csv::Trim::All)
        .from_reader(raw.trim_start_matches('\u{feff}').as_bytes());
    let headers = reader
        .headers()
        .map_err(|_| "Cabeçalho CSV inválido.")?
        .clone();
    let index = |name: &str| headers.iter().position(|v| v.eq_ignore_ascii_case(name));
    if ["Book Id", "Title", "Exclusive Shelf"]
        .iter()
        .any(|name| index(name).is_none())
    {
        return Err(
            "Selecione o CSV original do Goodreads com Book Id, Title e Exclusive Shelf.".into(),
        );
    }
    let mut seen = BTreeSet::new();
    let mut items = Vec::new();
    let mut skipped = 0;
    for row in reader.records() {
        let row = row.map_err(|_| "CSV inválido. Baixe a biblioteca novamente em UTF-8.")?;
        let field = |name: &str| index(name).and_then(|i| row.get(i)).unwrap_or("");
        let id = field("Book Id").parse::<u64>().unwrap_or(0);
        let title = field("Title");
        let shelf = field("Exclusive Shelf");
        if id == 0 || title.is_empty() || !seen.insert(id) {
            skipped += 1;
            continue;
        }
        let pages = field("Number of Pages")
            .parse::<u64>()
            .unwrap_or(0)
            .min(9999999);
        let rating = field("My Rating").parse::<u8>().unwrap_or(0);
        let label = match shelf {
            "read" => "Lido",
            "to-read" => "Quero ler",
            "currently-reading" => "Lendo",
            other => other,
        };
        let info = if (1..=5).contains(&rating) {
            format!("{label} · {rating} ★")
        } else {
            label.to_owned()
        };
        items.push(json!({"remote":format!("goodreads:{id}"),"kind":"book","title":title,"creator":field("Author"),
            "total":pages,"current":if shelf=="read"{pages}else{0},"complete":shelf=="read","shelf":shelf,
            "info":info,"dateRead":field("Date Read")}));
        if items.len() > LIMIT {
            return Err("O arquivo tem mais de 20 mil livros.".into());
        }
    }
    items.sort_by_key(|v| match text(&v["shelf"]) {
        "currently-reading" => 0,
        "to-read" => 1,
        _ => 2,
    });
    finish(items, skipped)
}

#[derive(Default)]
struct Title {
    title: String,
    year: u64,
    total: u64,
    watched: bool,
    episodes: BTreeSet<(u64, u64)>,
}

#[derive(Default)]
pub struct Library {
    titles: BTreeMap<(&'static str, u64), Title>,
    skipped: usize,
}

impl Library {
    pub fn add(&mut self, row: &Value, watched: bool) {
        let (kind, media) = if row["movie"].is_object() {
            ("film", &row["movie"])
        } else {
            ("series", &row["show"])
        };
        let id = number(&media["ids"]["trakt"]);
        if id == 0 || text(&media["title"]).is_empty() {
            self.skipped += 1;
            return;
        }
        let entry = self.titles.entry((kind, id)).or_default();
        entry.title = text(&media["title"]).to_owned();
        entry.year = number(&media["year"]).max(entry.year);
        let total = number(
            &media[if kind == "film" {
                "runtime"
            } else {
                "aired_episodes"
            }],
        );
        entry.total = entry.total.max(total.min(9999999));
        if !watched {
            return;
        }
        entry.watched = true;
        let mut record = |season: u64, episode: u64| {
            if season > 0 && episode > 0 {
                entry.episodes.insert((season, episode));
            }
        };
        let episode = &row["episode"];
        record(number(&episode["season"]), number(&episode["number"]));
        for season in row["seasons"].as_array().into_iter().flatten() {
            for ep in season["episodes"].as_array().into_iter().flatten() {
                if ep["plays"].as_u64() != Some(0) && ep["completed"].as_bool() != Some(false) {
                    record(number(&season["number"]), number(&ep["number"]));
                }
            }
        }
    }
    pub fn finish(self) -> Reply {
        let mut items = Vec::new();
        for ((kind, id), t) in self.titles {
            let film = kind == "film";
            let count = if film {
                if t.watched { t.total } else { 0 }
            } else {
                t.episodes.len() as u64
            };
            let complete = if film {
                t.watched
            } else {
                t.total > 0 && count >= t.total
            };
            let label = if !t.watched {
                "Para assistir"
            } else if complete {
                "Assistido"
            } else if count == 0 {
                "No histórico"
            } else {
                "Assistindo"
            };
            let info = if t.year > 0 {
                format!("{} · {label}", t.year)
            } else {
                label.to_string()
            };
            items.push(json!({"kind":kind,"remote":format!("trakt:{kind}:{id}"),"title":t.title,"creator":"",
              "year":t.year,"current":count,"total":t.total,"complete":complete,"info":info}));
        }
        items.sort_by_key(|v| (v["complete"] == true, number(&v["current"]) == 0));
        finish(items, self.skipped)
    }
}

pub fn trakt_file(raw: &str, watched: bool) -> Reply {
    let root: Value = serde_json::from_str(raw.trim_start_matches('\u{feff}'))
        .map_err(|_| "JSON inválido. Selecione um arquivo extraído do Trakt.")?;
    let rows = root
        .as_array()
        .ok_or("O arquivo deve conter uma lista JSON do Trakt.")?;
    let mut lib = Library::default();
    for row in rows {
        lib.add(row, watched);
    }
    lib.finish()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn csv_preserves_quoted_fields_and_ignores_duplicate_ids() {
        let result=goodreads("\u{feff}Book Id,Title,Author,Exclusive Shelf,Number of Pages,My Rating,My Review\r\n13,\"Um, dois\",C.,read,300,4,\"a\nb\"\r\n13,Outro,C.,read,300,,\r\n14,Livro,B.,currently-reading,,,\r\n").unwrap();
        assert_eq!(result["skipped"], 1);
        assert_eq!(result["items"][0]["total"], 0);
        assert_eq!(result["items"][1]["current"], 300);
        assert_eq!(result["items"][1]["title"], "Um, dois");
        assert!(goodreads("title,book\nx,y").is_err());
    }
    #[test]
    fn episodes_are_unique_across_history_and_watched_lists() {
        let mut lib = Library::default();
        let show = json!({"title":"Série","ids":{"trakt":11},"aired_episodes":8});
        lib.add(&json!({"show":show,"seasons":[{"number":1,"episodes":[{"number":1,"plays":2},{"number":2}]}]}),true);
        for (s, e) in [(1, 2), (0, 1), (2, 1)] {
            lib.add(
                &json!({"show":show,"episode":{"season":s,"number":e}}),
                true,
            );
        }
        lib.add(&json!({"show":show}), false);
        let output = lib.finish().unwrap();
        assert_eq!(output["items"][0]["current"], 3);
        assert_eq!(output["items"][0]["total"], 8);
        assert_eq!(output["items"].as_array().unwrap().len(), 1);
    }
    #[test]
    fn movie_runtime_and_unknown_length() {
        let movie = r#"[{"movie":{"title":"A","ids":{"trakt":1},"runtime":110}},{"movie":{"title":"B","ids":{"trakt":2}}}]"#;
        let seen = trakt_file(movie, true).unwrap();
        assert_eq!(seen["items"][0]["current"], 110);
        assert_eq!(seen["items"][1]["complete"], true);
        assert_eq!(trakt_file(movie, false).unwrap()["items"][0]["current"], 0);
        assert!(trakt_file("{}", true).is_err());
    }
}
