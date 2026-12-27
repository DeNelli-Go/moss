use std::sync::Arc;

use rustls::pki_types::{CertificateDer, PrivateKeyDer};

fn blocks(text: &str, label: &str) -> Vec<Vec<u8>> {
    let begin = format!("-----BEGIN {label}-----");
    let end = format!("-----END {label}-----");
    let mut out = Vec::new();
    let mut rest = text;
    while let Some(start) = rest.find(&begin) {
        let after = &rest[start + begin.len()..];
        let stop = match after.find(&end) {
            Some(stop) => stop,
            None => break,
        };
        let body: String = after[..stop].chars().filter(|character| !character.is_whitespace()).collect();
        if let Some(bytes) = crate::bytes::decode(&body) {
            out.push(bytes);
        }
        rest = &after[stop + end.len()..];
    }
    out
}

pub fn load_config(certificate_path: &str, key_path: &str) -> Result<Arc<rustls::ServerConfig>, String> {
    let certificate_text = std::fs::read_to_string(certificate_path)
        .map_err(|error| format!("cannot read the certificate at {certificate_path}: {error}"))?;
    let key_text = std::fs::read_to_string(key_path)
        .map_err(|error| format!("cannot read the key at {key_path}: {error}"))?;
    let certificates: Vec<CertificateDer<'static>> = blocks(&certificate_text, "CERTIFICATE")
        .into_iter()
        .map(CertificateDer::from)
        .collect();
    if certificates.is_empty() {
        return Err(format!("the certificate file at {certificate_path} holds no certificate"));
    }
    let key = if let Some(bytes) = blocks(&key_text, "PRIVATE KEY").into_iter().next() {
        PrivateKeyDer::Pkcs8(bytes.into())
    } else if let Some(bytes) = blocks(&key_text, "RSA PRIVATE KEY").into_iter().next() {
        PrivateKeyDer::Pkcs1(bytes.into())
    } else if let Some(bytes) = blocks(&key_text, "EC PRIVATE KEY").into_iter().next() {
        PrivateKeyDer::Sec1(bytes.into())
    } else {
        return Err(format!("the key file at {key_path} holds no private key"));
    };
    let config = rustls::ServerConfig::builder()
        .with_no_client_auth()
        .with_single_cert(certificates, key)
        .map_err(|error| format!("the certificate and the key were refused: {error}"))?;
    Ok(Arc::new(config))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_the_blocks_in_a_pem_file() {
        let text = "-----BEGIN CERTIFICATE-----\nSGVsbG8=\n-----END CERTIFICATE-----\n-----BEGIN CERTIFICATE-----\nV29ybGQ=\n-----END CERTIFICATE-----\n";
        let found = blocks(text, "CERTIFICATE");
        assert_eq!(found.len(), 2);
        assert_eq!(found[0], b"Hello".to_vec());
        assert_eq!(found[1], b"World".to_vec());
        assert!(blocks(text, "PRIVATE KEY").is_empty());
    }

    #[test]
    fn says_what_is_missing() {
        let error = load_config("/no/such/certificate.pem", "/no/such/key.pem").unwrap_err();
        assert!(error.contains("cannot read the certificate at /no/such/certificate.pem"));
    }
}
