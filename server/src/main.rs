use std::io::{self, Read};
use std::net::SocketAddr;
use std::time::Duration;

use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

use flowis_server::auth::{hash_password, validate_password};
use flowis_server::config::ServerConfig;
use flowis_server::db::{now_epoch_ms, ServerDb};
use flowis_server::{build_router, AppState};

#[tokio::main]
async fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let result = match args.first().map(String::as_str) {
        None | Some("serve") => run_serve().await,
        Some("reset-password") => run_reset_password(&args[1..]),
        Some("healthcheck") => run_healthcheck().await,
        Some(other) => Err(format!(
            "unknown command '{other}'. Usage: flowis-server [serve | reset-password <username> [--password <pw>] | healthcheck]"
        )),
    };

    if let Err(err) = result {
        eprintln!("[flowis-server] ERROR: {err}");
        std::process::exit(1);
    }
}

async fn run_serve() -> Result<(), String> {
    let config = ServerConfig::from_env().map_err(|e| e.to_string())?;
    let bind = config.bind;
    let db = ServerDb::open(&config.db_path).map_err(|e| e.to_string())?;
    let reg_mode = if config.allow_registration {
        if config.invite_code.is_some() {
            "invite-only"
        } else {
            "open"
        }
    } else {
        "closed"
    };
    let db_display = config.db_path.display().to_string();
    let state = AppState::new(db, config);
    let router = build_router(state);

    let listener = TcpListener::bind(bind)
        .await
        .map_err(|e| format!("failed to bind {bind}: {e}"))?;
    println!("[flowis-server] listening on {bind} (db: {db_display}, registration: {reg_mode})");

    axum::serve(
        listener,
        router.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .with_graceful_shutdown(shutdown_signal())
    .await
    .map_err(|e| format!("server error: {e}"))?;

    Ok(())
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };

    #[cfg(unix)]
    let terminate = async {
        if let Ok(mut sig) =
            tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        {
            sig.recv().await;
        }
    };

    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }
}

fn run_reset_password(args: &[String]) -> Result<(), String> {
    let username = args
        .first()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            "usage: flowis-server reset-password <username> [--password <pw>]".to_string()
        })?;

    let mut password_opt: Option<String> = None;
    let mut i = 1;
    while i < args.len() {
        if args[i] == "--password" {
            let val = args
                .get(i + 1)
                .ok_or_else(|| "--password requires a value".to_string())?;
            password_opt = Some(val.clone());
            i += 2;
        } else if let Some(val) = args[i].strip_prefix("--password=") {
            password_opt = Some(val.to_string());
            i += 1;
        } else {
            return Err(format!("unexpected argument '{}'", args[i]));
        }
    }

    let password = match password_opt {
        Some(pw) => pw,
        None => {
            eprintln!("Enter new password on stdin (8-128 chars):");
            let mut buf = String::new();
            io::stdin()
                .read_to_string(&mut buf)
                .map_err(|e| format!("failed to read stdin: {e}"))?;
            buf.trim_end_matches(&['\r', '\n'][..]).to_string()
        }
    };

    validate_password(&password)?;
    let (_data_dir, db_path) = ServerConfig::from_env_for_cli().map_err(|e| e.to_string())?;
    let db = ServerDb::open(&db_path).map_err(|e| e.to_string())?;
    let user = db
        .find_user_by_username(username)
        .map_err(|e| e.to_string())?
        .ok_or_else(|| format!("user '{username}' not found"))?;
    let hash = hash_password(&password)?;
    db.update_password_and_revoke_sessions(&user.id, &hash, None, now_epoch_ms())
        .map_err(|e| e.to_string())?;
    println!(
        "[flowis-server] password reset for '{}'; all existing sessions revoked.",
        user.username
    );
    Ok(())
}

async fn run_healthcheck() -> Result<(), String> {
    let port = ServerConfig::healthcheck_port_from_env();
    let addr = format!("127.0.0.1:{port}");
    let mut stream = tokio::time::timeout(Duration::from_secs(3), TcpStream::connect(&addr))
        .await
        .map_err(|_| format!("healthcheck connect timeout: {addr}"))?
        .map_err(|e| format!("healthcheck connect failed: {e}"))?;

    let req = format!(
        "GET /api/v1/health HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n"
    );
    stream
        .write_all(req.as_bytes())
        .await
        .map_err(|e| format!("healthcheck write failed: {e}"))?;

    let mut resp = Vec::with_capacity(256);
    tokio::time::timeout(Duration::from_secs(3), stream.read_to_end(&mut resp))
        .await
        .map_err(|_| "healthcheck read timeout".to_string())?
        .map_err(|e| format!("healthcheck read failed: {e}"))?;

    let text = String::from_utf8_lossy(&resp);
    let first_line = text.lines().next().unwrap_or("");
    if first_line.contains(" 200 ") {
        Ok(())
    } else {
        Err(format!("unexpected healthcheck status: '{first_line}'"))
    }
}
