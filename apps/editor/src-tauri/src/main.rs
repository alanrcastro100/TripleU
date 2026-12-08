#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs;
use std::path::PathBuf;
use std::process::Command;

#[tauri::command]
fn read_text_file(path: String) -> Result<String, String> {
    fs::read_to_string(&path).map_err(|e| format!("read_text_file({path}): {e}"))
}

#[tauri::command]
fn read_binary_file(path: String) -> Result<Vec<u8>, String> {
    fs::read(&path).map_err(|e| format!("read_binary_file({path}): {e}"))
}

#[tauri::command]
fn write_text_atomic(path: String, content: String) -> Result<(), String> {
    let target = PathBuf::from(&path);
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("create_dir_all: {e}"))?;
    }
    let tmp_path = target.with_extension("u3tmp");
    fs::write(&tmp_path, content.as_bytes()).map_err(|e| format!("write tmp: {e}"))?;
    fs::rename(&tmp_path, &target).map_err(|e| format!("rename tmp: {e}"))?;
    Ok(())
}

#[tauri::command]
fn write_binary_file(path: String, bytes: Vec<u8>) -> Result<(), String> {
    let target = PathBuf::from(&path);
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("create_dir_all: {e}"))?;
    }
    let tmp_path = target.with_extension("u3tmp");
    fs::write(&tmp_path, &bytes).map_err(|e| format!("write tmp: {e}"))?;
    fs::rename(&tmp_path, &target).map_err(|e| format!("rename tmp: {e}"))?;
    Ok(())
}

#[tauri::command]
fn copy_file_cmd(src_path: String, dest_path: String) -> Result<(), String> {
    let dest = PathBuf::from(&dest_path);
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("create_dir_all: {e}"))?;
    }
    fs::copy(&src_path, &dest).map_err(|e| format!("copy_file: {e}"))?;
    Ok(())
}

#[tauri::command]
fn move_file_cmd(src_path: String, dest_path: String) -> Result<(), String> {
    let dest = PathBuf::from(&dest_path);
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("create_dir_all: {e}"))?;
    }
    fs::rename(&src_path, &dest).map_err(|e| format!("move_file: {e}"))?;
    Ok(())
}

#[tauri::command]
fn remove_path_cmd(path: String) -> Result<(), String> {
    let target = PathBuf::from(&path);
    if target.is_dir() {
        fs::remove_dir_all(&target).map_err(|e| format!("remove_dir_all: {e}"))?;
    } else if target.exists() {
        fs::remove_file(&target).map_err(|e| format!("remove_file: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
fn mkdir_cmd(dir_path: String) -> Result<(), String> {
    fs::create_dir_all(&dir_path).map_err(|e| format!("mkdir: {e}"))
}

#[tauri::command]
fn path_exists_cmd(path: String) -> bool {
    PathBuf::from(&path).exists()
}

#[tauri::command]
fn list_dir_cmd(dir_path: String) -> Result<Vec<String>, String> {
    let mut entries = Vec::new();
    let rd = match fs::read_dir(&dir_path) {
        Ok(r) => r,
        Err(_) => return Ok(entries),
    };
    for entry in rd.flatten() {
        if let Some(name) = entry.file_name().to_str() {
            entries.push(name.to_string());
        }
    }
    entries.sort();
    Ok(entries)
}

#[tauri::command]
fn open_in_external_editor(file_path: String, editor_cmd: String) -> Result<(), String> {
    let cmd = editor_cmd.trim();
    if cmd.is_empty() {
        return Err("External editor command is empty".into());
    }
    Command::new(cmd)
        .arg(&file_path)
        .spawn()
        .map_err(|e| format!("Failed to launch '{cmd}': {e}"))?;
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            read_text_file,
            read_binary_file,
            write_text_atomic,
            write_binary_file,
            copy_file_cmd,
            move_file_cmd,
            remove_path_cmd,
            mkdir_cmd,
            path_exists_cmd,
            list_dir_cmd,
            open_in_external_editor,
        ])
        .run(tauri::generate_context!())
        .expect("error while running TripleU Editor");
}
