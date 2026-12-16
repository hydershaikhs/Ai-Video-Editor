#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod worker_supervisor;

use tauri::{Manager, RunEvent, State};
use worker_supervisor::{
    PairExchangeResponse, PairingCodeResponse, SupervisorState, WorkerSupervisorStatus,
};

#[tauri::command]
fn get_worker_status(state: State<'_, SupervisorState>) -> Result<WorkerSupervisorStatus, String> {
    state.status()
}

#[tauri::command]
fn get_pairing_code(state: State<'_, SupervisorState>) -> Result<PairingCodeResponse, String> {
    state.request_pairing_code()
}

#[tauri::command]
fn exchange_desktop_session(
    state: State<'_, SupervisorState>,
) -> Result<PairExchangeResponse, String> {
    state.exchange_desktop_session()
}

#[tauri::command]
fn restart_worker(state: State<'_, SupervisorState>) -> Result<WorkerSupervisorStatus, String> {
    state.restart()
}

fn main() {
    let port: u16 = std::env::var("WORKER_PORT")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(8742);

    let supervisor = SupervisorState::new(port);

    let app = tauri::Builder::default()
        .manage(supervisor)
        .setup(|app| {
            let state = app.state::<SupervisorState>();
            if let Err(err) = state.start() {
                eprintln!("[hyder-desktop] Warning starting local worker: {}", err);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_worker_status,
            get_pairing_code,
            exchange_desktop_session,
            restart_worker,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Hyder AI Studio desktop app");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            let state = app_handle.state::<SupervisorState>();
            state.stop();
        }
    });
}
