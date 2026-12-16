use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::thread;
use std::time::Duration;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorkerSupervisorStatus {
    pub running: bool,
    pub pid: Option<u32>,
    pub port: u16,
    pub worker_url: String,
    pub managed_by_tauri: bool,
    pub last_error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PairingCodeResponse {
    pub pairing_code: String,
    pub ttl_seconds: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PairExchangeResponse {
    pub session_token: String,
    pub expires_at: String,
    pub ttl_seconds: u64,
    pub client_name: String,
}

pub struct SupervisorState {
    inner: Mutex<SupervisorInner>,
}

struct SupervisorInner {
    child: Option<Child>,
    bootstrap_secret: String,
    port: u16,
    repo_root: PathBuf,
    last_error: Option<String>,
}

pub fn generate_bootstrap_secret() -> String {
    let mut bytes = [0u8; 24];
    getrandom::getrandom(&mut bytes).expect("OS CSPRNG unavailable");
    bytes.iter().map(|b| format!("{:02x}", b)).collect()
}

pub fn resolve_repo_root() -> PathBuf {
    if let Ok(explicit) = std::env::var("HYDER_REPO_ROOT") {
        let p = PathBuf::from(explicit);
        if p.join("services").join("worker").exists() {
            return p;
        }
    }

    // Walk up from current exe or current dir to locate services/worker
    let mut candidates = Vec::new();
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd);
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            candidates.push(parent.to_path_buf());
        }
    }

    for start in candidates {
        let mut cur: Option<&Path> = Some(start.as_path());
        while let Some(dir) = cur {
            if dir.join("services").join("worker").join("app").exists() {
                return dir.to_path_buf();
            }
            cur = dir.parent();
        }
    }

    PathBuf::from(r"D:\Antigravity Folder\Hyder--Ai--Agent")
}

impl SupervisorState {
    pub fn new(port: u16) -> Self {
        Self {
            inner: Mutex::new(SupervisorInner {
                child: None,
                bootstrap_secret: generate_bootstrap_secret(),
                port,
                repo_root: resolve_repo_root(),
                last_error: None,
            }),
        }
    }

    pub fn worker_url(port: u16) -> String {
        format!("http://127.0.0.1:{}", port)
    }

    pub fn start(&self) -> Result<WorkerSupervisorStatus, String> {
        let mut guard = self.inner.lock().map_err(|_| "Supervisor lock poisoned".to_string())?;
        if let Some(child) = guard.child.as_mut() {
            if let Ok(None) = child.try_wait() {
                return Ok(Self::build_status(&guard));
            }
        }

        let worker_dir = guard.repo_root.join("services").join("worker");
        let venv_python = worker_dir.join(".venv").join("Scripts").join("python.exe");
        let python_bin = if venv_python.exists() {
            venv_python
        } else {
            PathBuf::from("python")
        };

        let data_dir = guard.repo_root.join("data");
        let mut cmd = Command::new(&python_bin);
        cmd.current_dir(&worker_dir)
            .args([
                "-m",
                "uvicorn",
                "app.main:app",
                "--host",
                "127.0.0.1",
                "--port",
                &guard.port.to_string(),
            ])
            .env("WORKER_HOST", "127.0.0.1")
            .env("WORKER_PORT", guard.port.to_string())
            .env("HYDER_DATA_DIR", data_dir.to_string_lossy().as_ref())
            .env("WORKER_BOOTSTRAP_SECRET", &guard.bootstrap_secret)
            .stdout(Stdio::inherit())
            .stderr(Stdio::inherit());

        match cmd.spawn() {
            Ok(child) => {
                guard.child = Some(child);
                guard.last_error = None;
            }
            Err(err) => {
                let msg = format!("Failed to spawn Python worker ({}): {}", python_bin.display(), err);
                guard.last_error = Some(msg.clone());
                return Err(msg);
            }
        }

        let health_url = format!("{}/health", Self::worker_url(guard.port));
        drop(guard);

        for _ in 0..30 {
            if let Ok(res) = ureq::get(&health_url).timeout(Duration::from_millis(500)).call() {
                if res.status() == 200 {
                    return self.status();
                }
            }
            thread::sleep(Duration::from_millis(250));
        }

        self.status()
    }

    pub fn stop(&self) {
        if let Ok(mut guard) = self.inner.lock() {
            if let Some(mut child) = guard.child.take() {
                let _ = child.kill();
                let _ = child.wait();
            }
        }
    }

    pub fn restart(&self) -> Result<WorkerSupervisorStatus, String> {
        self.stop();
        {
            let mut guard = self.inner.lock().map_err(|_| "Supervisor lock poisoned".to_string())?;
            guard.bootstrap_secret = generate_bootstrap_secret();
        }
        self.start()
    }

    pub fn status(&self) -> Result<WorkerSupervisorStatus, String> {
        let mut guard = self.inner.lock().map_err(|_| "Supervisor lock poisoned".to_string())?;
        if let Some(child) = guard.child.as_mut() {
            if let Ok(Some(exit)) = child.try_wait() {
                guard.last_error = Some(format!("Worker exited with status {}", exit));
                guard.child = None;
            }
        }
        Ok(Self::build_status(&guard))
    }

    pub fn request_pairing_code(&self) -> Result<PairingCodeResponse, String> {
        let (url, secret) = {
            let guard = self.inner.lock().map_err(|_| "Supervisor lock poisoned".to_string())?;
            (
                format!("{}/internal/pairing-code", Self::worker_url(guard.port)),
                guard.bootstrap_secret.clone(),
            )
        };

        let res = ureq::post(&url)
            .set("X-Bootstrap-Secret", &secret)
            .timeout(Duration::from_secs(5))
            .call()
            .map_err(|e| format!("Failed to obtain pairing code from local worker: {}", e))?;

        res.into_json::<PairingCodeResponse>()
            .map_err(|e| format!("Invalid pairing code response: {}", e))
    }

    pub fn exchange_desktop_session(&self) -> Result<PairExchangeResponse, String> {
        let pairing = self.request_pairing_code()?;
        let url = {
            let guard = self.inner.lock().map_err(|_| "Supervisor lock poisoned".to_string())?;
            format!("{}/pair/exchange", Self::worker_url(guard.port))
        };

        let res = ureq::post(&url)
            .set("Origin", "http://tauri.localhost")
            .timeout(Duration::from_secs(5))
            .send_json(ureq::json!({
                "pairing_code": pairing.pairing_code,
                "client_name": "tauri-desktop"
            }))
            .map_err(|e| format!("Failed to exchange desktop pairing code: {}", e))?;

        res.into_json::<PairExchangeResponse>()
            .map_err(|e| format!("Invalid session exchange response: {}", e))
    }

    fn build_status(guard: &SupervisorInner) -> WorkerSupervisorStatus {
        let pid = guard.child.as_ref().map(|c| c.id());
        WorkerSupervisorStatus {
            running: pid.is_some(),
            pid,
            port: guard.port,
            worker_url: Self::worker_url(guard.port),
            managed_by_tauri: pid.is_some(),
            last_error: guard.last_error.clone(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bootstrap_secret_is_unique_and_hex() {
        let a = generate_bootstrap_secret();
        let b = generate_bootstrap_secret();
        assert_eq!(a.len(), 48);
        assert_ne!(a, b);
        assert!(a.chars().all(|c| c.is_ascii_hexdigit()));
    }

    #[test]
    fn resolves_repo_root_from_workspace() {
        let root = resolve_repo_root();
        assert!(root.join("services").join("worker").exists());
    }
}
