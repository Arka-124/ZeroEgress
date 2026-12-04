use std::env;
use std::fs;
use std::path::Path;

fn main() {
    let manifest_dir = env::var("CARGO_MANIFEST_DIR").expect("CARGO_MANIFEST_DIR not set");
    let pubkey_json_path = Path::new(&manifest_dir)
        .join("..")
        .join("src")
        .join("engine")
        .join("license")
        .join("rootPublicKey.json");

    println!("cargo:rerun-if-changed={}", pubkey_json_path.display());

    let raw_json = fs::read_to_string(&pubkey_json_path)
        .expect("Failed to read shared rootPublicKey.json");

    // Extract 64-char hex string from {"publicKeyHex": "..."} without adding a build-dep on serde_json
    let hex_key = raw_json
        .split("\"publicKeyHex\"")
        .nth(1)
        .and_then(|rest| rest.split('"').nth(1))
        .expect("Missing publicKeyHex in rootPublicKey.json")
        .trim();

    assert_eq!(hex_key.len(), 64, "Ed25519 publicKeyHex must be 64 hex characters");

    let mut bytes = [0u8; 32];
    for (i, slot) in bytes.iter_mut().enumerate() {
        *slot = u8::from_str_radix(&hex_key[i * 2..i * 2 + 2], 16)
            .expect("Invalid hex digit in rootPublicKey.json");
    }

    let out_dir = env::var("OUT_DIR").expect("OUT_DIR not set");
    let dest_path = Path::new(&out_dir).join("root_pubkey.rs");
    let byte_literals: Vec<String> = bytes.iter().map(|b| format!("0x{b:02x}")).collect();
    let generated = format!(
        "pub const ROOT_PUBKEY_BYTES: [u8; 32] = [{}];\n",
        byte_literals.join(", ")
    );
    fs::write(dest_path, generated).expect("Failed to write root_pubkey.rs");

    tauri_build::build();
}
