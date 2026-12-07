import { invoke } from "@tauri-apps/api/core";
import type { ProjectFs } from "../core/ProjectFs.js";

export function isTauriEnvironment(): boolean {
  return (
    typeof window !== "undefined" &&
    "__TAURI_INTERNALS__" in (window as unknown as Record<string, unknown>)
  );
}

export class TauriProjectFs implements ProjectFs {
  async readText(path: string): Promise<string> {
    return invoke<string>("read_text_file", { path });
  }

  async readBinary(path: string): Promise<Uint8Array> {
    const bytes = await invoke<number[]>("read_binary_file", { path });
    return new Uint8Array(bytes);
  }

  async writeTextAtomic(path: string, content: string): Promise<void> {
    await invoke("write_text_atomic", { path, content });
  }

  async writeBinary(path: string, content: Uint8Array): Promise<void> {
    await invoke("write_binary_file", { path, bytes: Array.from(content) });
  }

  async copyFile(srcPath: string, destPath: string): Promise<void> {
    await invoke("copy_file_cmd", { srcPath, destPath });
  }

  async moveFile(srcPath: string, destPath: string): Promise<void> {
    await invoke("move_file_cmd", { srcPath, destPath });
  }

  async removeFile(path: string): Promise<void> {
    await invoke("remove_path_cmd", { path });
  }

  async mkdir(dirPath: string): Promise<void> {
    await invoke("mkdir_cmd", { dirPath });
  }

  async exists(path: string): Promise<boolean> {
    return invoke<boolean>("path_exists_cmd", { path });
  }

  async listDir(dirPath: string): Promise<readonly string[]> {
    return invoke<string[]>("list_dir_cmd", { dirPath });
  }
}

export async function openInExternalEditor(
  filePath: string,
  editorCmd: string,
): Promise<void> {
  if (!isTauriEnvironment()) {
    throw new Error("External IDE launch requires the Tauri desktop app.");
  }
  await invoke("open_in_external_editor", { filePath, editorCmd });
}
