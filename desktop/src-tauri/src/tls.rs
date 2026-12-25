use std::fs;
use std::net::IpAddr;
use std::path::{Path, PathBuf};
use std::process::Command;

use rcgen::{BasicConstraints, CertificateParams, DistinguishedName, DnType, IsCa, KeyPair, SanType};
use tracing::{info, warn};

pub struct TlsArtifacts {
    pub cert_path: PathBuf,
    pub key_path: PathBuf,
    pub root_ca_path: PathBuf,
}

/// Ensures a TLS leaf cert covering localhost, 127.0.0.1, and every active LAN IP.
/// Reuses the existing mkcert CA when present so the installed Android APK keeps trusting TLS.
pub fn ensure_tls_certs(certs_dir: &Path, lan_ips: &[String]) -> Result<TlsArtifacts, String> {
    fs::create_dir_all(certs_dir).map_err(|e| format!("Failed creating certs dir: {e}"))?;
    let cert_path = certs_dir.join("tether-cert.pem");
    let key_path = certs_dir.join("tether-key.pem");
    let root_ca_path = certs_dir.join("tether-rootCA.pem");
    let root_ca_key_path = certs_dir.join("tether-rootCA-key.pem");

    let mut target_ips: Vec<String> = vec!["127.0.0.1".to_string()];
    for ip in lan_ips {
        if !target_ips.contains(ip) {
            target_ips.push(ip.clone());
        }
    }

    if cert_path.is_file() && key_path.is_file() && cert_covers_ips(&cert_path, &target_ips) {
        return Ok(TlsArtifacts {
            cert_path,
            key_path,
            root_ca_path,
        });
    }

    if try_mkcert_refresh(&cert_path, &key_path, &root_ca_path, &target_ips) {
        info!("TLS certificate refreshed via mkcert for {:?}", target_ips);
        return Ok(TlsArtifacts {
            cert_path,
            key_path,
            root_ca_path,
        });
    }

    generate_with_rcgen(
        &cert_path,
        &key_path,
        &root_ca_path,
        &root_ca_key_path,
        &target_ips,
    )?;
    info!("TLS certificate generated via rcgen for {:?}", target_ips);
    Ok(TlsArtifacts {
        cert_path,
        key_path,
        root_ca_path,
    })
}

fn cert_covers_ips(cert_path: &Path, required_ips: &[String]) -> bool {
    let Ok(text) = fs::read(cert_path) else {
        return false;
    };
    let haystack = String::from_utf8_lossy(&text);
    // Avoid pulling a heavy x509 parser just to compare SANs; track last generated SANs in sidecar.
    let san_path = cert_path.with_extension("sans");
    if let Ok(saved) = fs::read_to_string(&san_path) {
        return required_ips.iter().all(|ip| saved.lines().any(|l| l.trim() == ip));
    }
    let _ = haystack;
    false
}

fn write_san_marker(cert_path: &Path, ips: &[String]) {
    let _ = fs::write(cert_path.with_extension("sans"), ips.join("\n"));
}

fn try_mkcert_refresh(
    cert_path: &Path,
    key_path: &Path,
    root_ca_path: &Path,
    ips: &[String],
) -> bool {
    // Only reuse mkcert when our workspace already has tether-rootCA.pem (APK trust continuity).
    if !root_ca_path.is_file() {
        return false;
    }
    let mut args = vec![
        "-cert-file".to_string(),
        cert_path.to_string_lossy().to_string(),
        "-key-file".to_string(),
        key_path.to_string_lossy().to_string(),
        "localhost".to_string(),
    ];
    for ip in ips {
        args.push(ip.clone());
    }
    match Command::new("mkcert").args(&args).status() {
        Ok(status) if status.success() => {
            write_san_marker(cert_path, ips);
            true
        }
        Ok(status) => {
            warn!("mkcert exited with status {status}; falling back to rcgen");
            false
        }
        Err(_) => false,
    }
}

fn generate_with_rcgen(
    cert_path: &Path,
    key_path: &Path,
    root_ca_path: &Path,
    root_ca_key_path: &Path,
    ips: &[String],
) -> Result<(), String> {
    let ca_key = if root_ca_key_path.is_file() {
        let pem = fs::read_to_string(root_ca_key_path)
            .map_err(|e| format!("Failed reading CA key: {e}"))?;
        KeyPair::from_pem(&pem).map_err(|e| format!("Invalid CA key: {e}"))?
    } else {
        let kp = KeyPair::generate().map_err(|e| format!("CA keygen failed: {e}"))?;
        fs::write(root_ca_key_path, kp.serialize_pem())
            .map_err(|e| format!("Failed writing CA key: {e}"))?;
        kp
    };

    let mut ca_params = CertificateParams::default();
    let mut dn = DistinguishedName::new();
    dn.push(DnType::CommonName, "Tether Local Root CA");
    ca_params.distinguished_name = dn;
    ca_params.is_ca = IsCa::Ca(BasicConstraints::Unconstrained);
    let ca_cert = ca_params
        .self_signed(&ca_key)
        .map_err(|e| format!("CA self-sign failed: {e}"))?;
    fs::write(root_ca_path, ca_cert.pem()).map_err(|e| format!("Failed writing CA cert: {e}"))?;

    let mut leaf_params = CertificateParams::new(vec!["localhost".to_string()])
        .map_err(|e| format!("Leaf params failed: {e}"))?;
    for ip_str in ips {
        if let Ok(ip) = ip_str.parse::<IpAddr>() {
            leaf_params.subject_alt_names.push(SanType::IpAddress(ip));
        }
    }
    let leaf_key = KeyPair::generate().map_err(|e| format!("Leaf keygen failed: {e}"))?;
    let leaf_cert = leaf_params
        .signed_by(&leaf_key, &ca_cert, &ca_key)
        .map_err(|e| format!("Leaf signing failed: {e}"))?;

    fs::write(cert_path, leaf_cert.pem()).map_err(|e| format!("Failed writing leaf cert: {e}"))?;
    fs::write(key_path, leaf_key.serialize_pem())
        .map_err(|e| format!("Failed writing leaf key: {e}"))?;
    write_san_marker(cert_path, ips);
    Ok(())
}
