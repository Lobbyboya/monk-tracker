use base64::{Engine, engine::general_purpose::STANDARD};
use std::{env, fs, path::PathBuf};

fn main() {
    println!("cargo:rerun-if-changed=ui");
    let mut html = fs::read_to_string("ui/index.html").unwrap();
    for (font, file) in [("Manrope", "manrope"), ("Instrument Serif", "serif")] {
        let data = STANDARD.encode(fs::read(format!("ui/vendor/{file}.woff2")).unwrap());
        let style = if file == "serif" {
            "font-style:italic"
        } else {
            "font-weight:200 800"
        };
        html = html.replace("/*fonts*/", &format!("@font-face{{font-family:'{font}';src:url(data:font/woff2;base64,{data}) format('woff2');{style}}}\n/*fonts*/"));
    }
    for name in [
        "base",
        "habits",
        "planner",
        "finance",
        "focus",
        "integrations",
    ] {
        let css = fs::read_to_string(format!("ui/{name}.css")).unwrap();
        html = html.replace("/*style*/", &(css + "\n/*style*/"));
    }
    for name in [
        "vendor/icons",
        "core",
        "symbols",
        "habits",
        "planner",
        "finance",
        "integrations",
        "focus",
        "areas",
        "home.generated",
        "app",
    ] {
        let js = fs::read_to_string(format!("ui/{name}.js")).unwrap();
        html = html.replace(
            "<!--script-->",
            &format!("<script>\n{js}\n</script>\n<!--script-->"),
        );
    }
    fs::write(
        PathBuf::from(env::var_os("OUT_DIR").unwrap()).join("ritmo.html"),
        html,
    )
    .unwrap();
}
