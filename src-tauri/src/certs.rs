use axum_server::tls_rustls::RustlsConfig;
use rcgen::{CertificateParams, DnType, KeyPair};
use sha2::{Digest, Sha256};
use std::fs;
use std::path::PathBuf;

pub struct TlsIdentity {
    pub fingerprint: String,
    pub tls_config: RustlsConfig,
}

fn cert_dir() -> PathBuf {
    let base = dirs::config_dir().unwrap_or_else(|| PathBuf::from("."));
    base.join("zhare")
}

pub async fn load_or_create_identity() -> Result<TlsIdentity, String> {
    let dir = cert_dir();
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create config dir: {e}"))?;

    let cert_path = dir.join("cert.pem");
    let key_path = dir.join("key.pem");
    let fp_path = dir.join("fingerprint.txt");

    let (mut cert_pem, mut key_pem, mut fingerprint) =
        if cert_path.exists() && key_path.exists() && fp_path.exists() {
            let c = fs::read_to_string(&cert_path).ok();
            let k = fs::read_to_string(&key_path).ok();
            let f = fs::read_to_string(&fp_path).ok();
            match (c, k, f) {
                (Some(c), Some(k), Some(f)) if !c.is_empty() && !k.is_empty() && !f.trim().is_empty() => {
                    (c, k, f.trim().to_string())
                }
                _ => generate_and_save(&cert_path, &key_path, &fp_path)?,
            }
        } else {
            generate_and_save(&cert_path, &key_path, &fp_path)?
        };

    // Corrupt/truncated PEMs on disk would otherwise kill startup: regenerate once.
    let tls_config = match RustlsConfig::from_pem(cert_pem.clone().into_bytes(), key_pem.clone().into_bytes()).await {
        Ok(cfg) => cfg,
        Err(_) => {
            (cert_pem, key_pem, fingerprint) = generate_and_save(&cert_path, &key_path, &fp_path)?;
            RustlsConfig::from_pem(cert_pem.into_bytes(), key_pem.into_bytes())
                .await
                .map_err(|e| format!("Failed to build TLS config: {e}"))?
        }
    };

    Ok(TlsIdentity {
        fingerprint,
        tls_config,
    })
}

fn generate_and_save(
    cert_path: &PathBuf,
    key_path: &PathBuf,
    fp_path: &PathBuf,
) -> Result<(String, String, String), String> {
    let mut params = CertificateParams::new(vec!["zhare.local".to_string(), "localhost".to_string()])
        .map_err(|e| format!("CertificateParams error: {e}"))?;
    params
        .distinguished_name
        .push(DnType::CommonName, "Zhare LocalSend");
    params
        .distinguished_name
        .push(DnType::OrganizationName, "Zhare");

    let key_pair = KeyPair::generate().map_err(|e| format!("KeyPair error: {e}"))?;
    let cert = params
        .self_signed(&key_pair)
        .map_err(|e| format!("Self-sign error: {e}"))?;

    let cert_pem = cert.pem();
    let key_pem = key_pair.serialize_pem();
    let der = cert.der();

    let mut hasher = Sha256::new();
    hasher.update(der.as_ref());
    let fingerprint = hex::encode(hasher.finalize());

    let _ = fs::write(cert_path, &cert_pem);
    let _ = fs::write(key_path, &key_pem);
    let _ = fs::write(fp_path, &fingerprint);

    Ok((cert_pem, key_pem, fingerprint))
}
