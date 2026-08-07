/**
 * The desktop host, when there is one.
 *
 * The same bundle runs in a browser during development and inside Tauri when
 * shipped, so every capability here is probed rather than assumed. Detection is
 * a runtime check and the Tauri modules are imported dynamically, which keeps
 * them out of the browser bundle entirely — a web build never pays for the
 * desktop code path.
 *
 * Every function degrades rather than throws. `openDocument` in a browser
 * returns `undefined`, and the caller falls back to the download-and-upload
 * behaviour that already worked.
 */

export interface HostInfo {
  readonly desktop: boolean;
  readonly version: string;
  readonly os: string;
}

const FILTERS = [
  { name: 'MathTyper document', extensions: ['mt', 'txt'] },
  { name: 'All files', extensions: ['*'] },
];

/**
 * True when running inside the Tauri host.
 *
 * Checks for the injected global rather than the user agent: the webview's user
 * agent is the platform's own, so there is nothing in it to match on.
 */
export function isDesktop(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

async function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke: call } = await import('@tauri-apps/api/core');
  return call<T>(command, args);
}

export async function hostInfo(): Promise<HostInfo | undefined> {
  if (!isDesktop()) return undefined;
  try {
    return await invoke<HostInfo>('host_info');
  } catch {
    return undefined;
  }
}

export interface OpenedDocument {
  readonly path: string;
  readonly contents: string;
}

/** Native open dialog, then read. `undefined` when cancelled or unavailable. */
export async function openDocument(): Promise<OpenedDocument | undefined> {
  if (!isDesktop()) return undefined;
  try {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const picked = await open({ multiple: false, directory: false, filters: FILTERS });
    if (typeof picked !== 'string') return undefined;
    return await invoke<OpenedDocument>('read_document', { path: picked });
  } catch {
    return undefined;
  }
}

/**
 * Writes to `path` when given one, otherwise asks where to put it.
 *
 * Returns the path actually written so the caller can remember it and make the
 * next save silent — a save that re-asks every time is not a save.
 */
export async function saveDocument(
  contents: string,
  path?: string,
  suggestedName = 'document.mt',
): Promise<string | undefined> {
  if (!isDesktop()) return undefined;
  try {
    let target = path;
    if (target === undefined) {
      const { save } = await import('@tauri-apps/plugin-dialog');
      const picked = await save({ defaultPath: suggestedName, filters: FILTERS });
      if (typeof picked !== 'string') return undefined;
      target = picked;
    }
    await invoke<void>('write_document', { path: target, contents });
    return target;
  } catch {
    return undefined;
  }
}

/** Save-as for generated artefacts (`.tex`), which never reuse a remembered path. */
export async function saveGenerated(
  contents: string,
  suggestedName: string,
  extension: string,
  label: string,
): Promise<string | undefined> {
  if (!isDesktop()) return undefined;
  try {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const picked = await save({
      defaultPath: suggestedName,
      filters: [{ name: label, extensions: [extension] }],
    });
    if (typeof picked !== 'string') return undefined;
    await invoke<void>('write_document', { path: picked, contents });
    return picked;
  } catch {
    return undefined;
  }
}

/** Sets the window title so the open file is visible where a user expects it. */
export async function setWindowTitle(title: string): Promise<void> {
  if (!isDesktop()) return;
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    await getCurrentWindow().setTitle(title);
  } catch {
    // A title is cosmetic; failing to set one is never worth surfacing.
  }
}
