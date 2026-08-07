import { useCallback, useEffect, useState } from 'react';
import type { Theme } from '../storage.ts';
import { exportPdf, exportTexDocument } from '../export.ts';
import type { Block } from '../../core/document/blocks.ts';
import type { DocumentFileState } from '../useDocumentFile.ts';

interface ToolbarProps {
  readonly latex: string;
  readonly source: string;
  readonly blocks: readonly Block[];
  readonly theme: Theme;
  readonly file: DocumentFileState;
  onOpen(): void;
  onToggleTheme(): void;
}

/**
 * Getting the result out of the app.
 *
 * Each button keeps the same name through the whole flow: "Copy LaTeX" becomes
 * "Copied", then reverts. No toast, no dialog — the label is the confirmation,
 * and it appears exactly where the user is already looking.
 */
export function Toolbar({
  latex,
  source,
  blocks,
  theme,
  file,
  onOpen,
  onToggleTheme,
}: ToolbarProps): React.JSX.Element {
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    if (copied === null) return;
    const timer = setTimeout(() => setCopied(null), 1400);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = useCallback(async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
    } catch {
      // Clipboard access needs a secure context and a user gesture. When it is
      // unavailable, select the text so ⌘C still works rather than failing
      // silently.
      const node = document.querySelector('.mt-latex');
      if (node) {
        const range = document.createRange();
        range.selectNodeContents(node);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
      }
    }
  }, []);

  return (
    <div className="mt-titlebar-actions">
      {file.available && (
        <>
          <button type="button" className="mt-btn" onClick={onOpen}>
            Open
          </button>
          <button
            type="button"
            className="mt-btn"
            onClick={() => void file.save(source)}
            title={file.path ?? 'Choose where to save'}
          >
            {file.dirty || file.path === undefined ? 'Save' : 'Saved'}
          </button>
          <span className="mt-toolbar-divider" aria-hidden="true" />
        </>
      )}
      <button
        type="button"
        className="mt-btn"
        onClick={() => void copy('latex', latex)}
        disabled={latex.length === 0}
      >
        {copied === 'latex' ? 'Copied' : 'Copy LaTeX'}
      </button>
      <button
        type="button"
        className="mt-btn"
        onClick={() => void copy('math', `$$${latex}$$`)}
        disabled={latex.length === 0}
      >
        {copied === 'math' ? 'Copied' : 'Copy as $$…$$'}
      </button>
      <button
        type="button"
        className="mt-btn"
        onClick={() => void exportTexDocument(blocks, source)}
      >
        Export .tex
      </button>
      <button type="button" className="mt-btn" onClick={() => exportPdf()}>
        Save PDF
      </button>
      <button
        type="button"
        className="mt-btn mt-btn--ghost"
        onClick={onToggleTheme}
        aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
        title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
      >
        {theme === 'dark' ? '☾' : '☀'}
      </button>
    </div>
  );
}
