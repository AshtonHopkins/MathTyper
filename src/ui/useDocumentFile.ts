import { useCallback, useEffect, useState } from 'react';
import { isDesktop, openDocument, saveDocument, setWindowTitle } from './desktop.ts';

/**
 * The open file, on desktop.
 *
 * A desktop editor is expected to have a document that lives somewhere, a title
 * bar that says which one, and a dirty marker that tells you whether closing
 * would lose anything. None of that exists in the browser build, where autosave
 * to local storage is the whole story — so every function here is a no-op
 * without a host and the caller needs no branch of its own.
 */

export interface DocumentFileState {
  /** Absolute path once saved or opened; absent for an untitled document. */
  readonly path: string | undefined;
  /** True when the buffer differs from what is on disk. */
  readonly dirty: boolean;
  readonly available: boolean;
  open(): Promise<string | undefined>;
  save(contents: string): Promise<void>;
  saveAs(contents: string): Promise<void>;
}

const basename = (path: string): string => path.split(/[\\/]/).pop() ?? path;

export function useDocumentFile(source: string): DocumentFileState {
  const [path, setPath] = useState<string>();
  const [savedContents, setSavedContents] = useState<string>();
  const available = isDesktop();

  const dirty = available && savedContents !== undefined && source !== savedContents;

  // The title carries the two facts a desktop user reads without thinking:
  // which file, and whether it is unsaved.
  useEffect(() => {
    if (!available) return;
    const name = path === undefined ? 'Untitled' : basename(path);
    void setWindowTitle(`${dirty ? '• ' : ''}${name} — MathTyper`);
  }, [available, path, dirty]);

  const open = useCallback(async (): Promise<string | undefined> => {
    const opened = await openDocument();
    if (opened === undefined) return undefined;
    setPath(opened.path);
    setSavedContents(opened.contents);
    return opened.contents;
  }, []);

  const save = useCallback(
    async (contents: string): Promise<void> => {
      const written = await saveDocument(contents, path);
      if (written === undefined) return;
      setPath(written);
      setSavedContents(contents);
    },
    [path],
  );

  const saveAs = useCallback(async (contents: string): Promise<void> => {
    const written = await saveDocument(contents, undefined);
    if (written === undefined) return;
    setPath(written);
    setSavedContents(contents);
  }, []);

  return { path, dirty, available, open, save, saveAs };
}
