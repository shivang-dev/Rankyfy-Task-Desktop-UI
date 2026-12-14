use std::env;

/// The API address can be pointed elsewhere at build time (for staging);
/// production is the default. No secrets are compiled into the app.
fn main() {
    println!("cargo:rerun-if-env-changed=RANKYFY_API_TARGET");
    let target = env::var("RANKYFY_API_TARGET").unwrap_or_default();
    println!("cargo:rustc-env=RANKYFY_API_TARGET={target}");
    tauri_build::build()
}
