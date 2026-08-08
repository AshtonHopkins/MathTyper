import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DocumentCompiler } from '../core/pipeline/document.ts';
import type { DocumentResult } from '../core/pipeline/document.ts';
import { countNodes } from '../core/ast/visitor.ts';
import { MathEditor } from '../editor/MathEditor.tsx';
import { STARTER_EXAMPLES } from '../editor/completions.ts';
import { DocumentSheet } from './components/DocumentSheet.tsx';
import { summarise } from '../core/document/export.ts';
import { IssueList } from './components/IssueList.tsx';
import { Interpretations } from './components/Interpretations.tsx';
import { Resolutions } from './components/Resolutions.tsx';
import { StatusBar } from './components/StatusBar.tsx';
import { Toolbar } from './components/Toolbar.tsx';
import { HistoryPanel } from './components/HistoryPanel.tsx';
import { Suggestions } from './components/Suggestions.tsx';
import { useSuggestions } from './useSuggestions.ts';
import { useDocumentFile } from './useDocumentFile.ts';
import { useCorrectionCapture } from './useCorrectionCapture.ts';
import {
  loadDocument,
  loadHistory,
  loadResolutions,
  loadTheme,
  pushHistory,
  saveDocument,
  saveResolutions,
  saveTheme,
} from './storage.ts';
import type { HistoryEntry, Theme } from './storage.ts';

const DEFAULT_SOURCE = 'integral from zero to infinity of x squared e to the minus x dx';

export function App(): React.JSX.Element {
  const [initialDoc] = useState(() => loadDocument() ?? DEFAULT_SOURCE);
  const [source, setSource] = useState(initialDoc);
  const [resolutions, setResolutions] = useState<Map<string, string>>(() => loadResolutions());
  const [theme, setTheme] = useState<Theme>(() => loadTheme());
  const [history, setHistory] = useState<HistoryEntry[]>(() => loadHistory());
  const [replaceWith, setReplaceWith] = useState<{ source: string; nonce: number }>();
  const nonce = useRef(0);

  // One compiler instance for the session, so its per-line cache survives
  // across renders. Recreating it on every render would throw the cache away
  // and defeat the point.
  const compiler = useRef<DocumentCompiler>(null);
  compiler.current ??= new DocumentCompiler();

  /**
   * The whole document, compiled synchronously on every keystroke.
   *
   * No debounce and no worker. A full compile is ~7 µs and a worker round trip
   * is ~46 µs, so deferring the work could only make the preview later than it
   * needs to be — the measurement is in docs/PERFORMANCE.md.
   */
  const result: DocumentResult = useMemo(
    () => (compiler.current as DocumentCompiler).compile(source, resolutions),
    [source, resolutions],
  );

  useEffect(() => {
    saveTheme(theme);
  }, [theme]);

  // Autosave is debounced because it touches localStorage, which is
  // synchronous and can block the main thread — the one place in this app
  // where waiting is the right call.
  useEffect(() => {
    const timer = setTimeout(() => saveDocument(source), 400);
    return () => clearTimeout(timer);
  }, [source]);

  // Record complete expressions only. A partial tree is a keystroke, not a
  // result worth remembering.
  const joinedLatex = useMemo(() => result.latexLines.join('\n'), [result.latexLines]);

  useEffect(() => {
    if (result.partial || source.trim().length === 0) return;
    const timer = setTimeout(() => {
      setHistory(pushHistory({ source, latex: joinedLatex, at: Date.now() }));
    }, 1500);
    return () => clearTimeout(timer);
  }, [source, result.partial, joinedLatex]);

  const resolve = useCallback((signature: string, choiceId: string) => {
    setResolutions((previous) => {
      const next = new Map(previous);
      next.set(signature, choiceId);
      saveResolutions(next);
      return next;
    });
  }, []);

  const forget = useCallback((signature: string) => {
    setResolutions((previous) => {
      const next = new Map(previous);
      next.delete(signature);
      saveResolutions(next);
      return next;
    });
  }, []);

  const forgetAll = useCallback(() => {
    const empty = new Map<string, string>();
    saveResolutions(empty);
    setResolutions(empty);
  }, []);

  const replaceDocument = useCallback((next: string) => {
    nonce.current += 1;
    setSource(next);
    setReplaceWith({ source: next, nonce: nonce.current });
  }, []);

  // The open file, on desktop. Every method is a no-op in the browser, so
  // nothing here needs a branch of its own.
  const file = useDocumentFile(source);

  const openFile = useCallback(() => {
    void file.open().then((contents) => {
      if (contents !== undefined) replaceDocument(contents);
    });
  }, [file, replaceDocument]);

  /**
   * The shortcuts a desktop editor is expected to have.
   *
   * Registered on the window rather than in the CodeMirror keymap so they work
   * with focus anywhere in the app — a user who has just clicked the preview
   * still expects ⌘S to save.
   */
  useEffect(() => {
    if (!file.available) return;

    const onKey = (event: KeyboardEvent): void => {
      if (!(event.metaKey || event.ctrlKey)) return;
      const key = event.key.toLowerCase();

      if (key === 's') {
        event.preventDefault();
        void (event.shiftKey ? file.saveAs(source) : file.save(source));
      } else if (key === 'o') {
        event.preventDefault();
        openFile();
      }
    };

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [file, source, openFile]);

  const annotations = useMemo(
    () => ({
      tokens: result.tokens,
      diagnostics: result.diagnostics,
      ambiguities: result.ambiguities,
    }),
    [result],
  );

  const visibleIssues = useMemo(
    () => result.diagnostics.filter((d) => d.severity !== 'info' || result.partial),
    [result],
  );

  const unresolved = useMemo(
    () => result.ambiguities.filter((a) => !a.resolvedByUser),
    [result.ambiguities],
  );

  // Repair suggestions run only when the compiler actually failed, debounced
  // and abortable — never on the typing path. See useSuggestions.
  const repair = useSuggestions(result.blocks);

  // Every fix the user makes by hand becomes evidence for the next one.
  useCorrectionCapture(result.blocks, repair.remember);

  /**
   * Applies a suggestion to the one line it was computed for.
   *
   * Replacing the whole document would discard every other line, which was
   * survivable when a document was one expression and is not now.
   */
  const applySuggestion = useCallback(
    (replacement: string) => {
      if (repair.line === undefined) return;
      const lines = source.split('\n');
      const before = lines[repair.line];
      if (before === undefined) return;

      repair.remember(before, replacement, 'accepted-suggestion');
      lines[repair.line] = replacement;
      replaceDocument(lines.join('\n'));
    },
    [repair, source, replaceDocument],
  );

  const nodeCount = useMemo(
    () =>
      result.blocks.reduce(
        (total, block) => (block.kind === 'Math' ? total + countNodes(block.result.ast) : total),
        0,
      ),
    [result.blocks],
  );

  const outline = useMemo(() => summarise(result.blocks), [result.blocks]);

  return (
    <div className="mt-app">
      <header className="mt-titlebar">
        <h1 className="mt-wordmark">
          Math<em>Typer</em>
        </h1>
        <span className="mt-tagline">Write mathematics in English. Get LaTeX.</span>
        <Toolbar
          latex={joinedLatex}
          source={source}
          blocks={result.blocks}
          theme={theme}
          file={file}
          onOpen={openFile}
          onToggleTheme={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
        />
      </header>

      <main className="mt-main">
        <section className="mt-pane mt-pane--source" aria-label="Source">
          <h2 className="mt-label">
            Source
            {result.lines.length > 1 && (
              <span className="mt-label-count">{result.lines.length} lines</span>
            )}
          </h2>
          <div className="mt-editor-wrap">
            <MathEditor
              initialDoc={initialDoc}
              annotations={annotations}
              onChange={setSource}
              onCursor={() => undefined}
              replaceWith={replaceWith}
            />
          </div>

          <div className="mt-panels">
            <Interpretations
              records={unresolved}
              lines={result.lines}
              resolutions={resolutions}
              onResolve={resolve}
            />
            <IssueList diagnostics={visibleIssues} source={source} />
            <Resolutions resolutions={resolutions} onForget={forget} onForgetAll={forgetAll} />
            <Suggestions
              suggestions={repair.suggestions}
              pending={repair.pending}
              onApply={applySuggestion}
            />

            <h2 className="mt-label">Try</h2>
            <div className="mt-examples">
              {STARTER_EXAMPLES.map((example) => (
                <button
                  key={example.label}
                  type="button"
                  className="mt-example"
                  onClick={() => replaceDocument(example.source)}
                >
                  {example.label}
                </button>
              ))}
            </div>

            <HistoryPanel entries={history} onPick={replaceDocument} />
          </div>
        </section>

        <section className="mt-pane mt-pane--output" aria-label="Rendered output">
          <div className="mt-output-inner">
            <h2 className="mt-label">
              Document
              <span className="mt-label-count">
                {[
                  outline.headings > 0 && `${outline.headings} heading${outline.headings === 1 ? '' : 's'}`,
                  outline.maths > 0 && `${outline.maths} equation${outline.maths === 1 ? '' : 's'}`,
                  outline.prose > 0 && `${outline.prose} paragraph${outline.prose === 1 ? '' : 's'}`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </h2>
            <div className="mt-sheet-frame">
              <DocumentSheet blocks={result.blocks} onSetMode={resolve} />
            </div>

            <h2 className="mt-label">
              LaTeX
              <span className="mt-label-count">{joinedLatex.length} chars</span>
            </h2>
            <div className="mt-latex-frame">
              <pre className="mt-latex">
                {joinedLatex.length > 0 ? (
                  joinedLatex
                ) : (
                  <span className="mt-latex-empty">Nothing to show yet.</span>
                )}
              </pre>
            </div>
          </div>
        </section>
      </main>

      <StatusBar
        elapsedMs={result.elapsedMs}
        nodes={nodeCount}
        tokens={result.tokens.length}
        diagnostics={result.diagnostics}
        ambiguities={unresolved.length}
        partial={result.partial}
        cacheHits={result.cacheHits}
        lines={result.lines.length}
      />
    </div>
  );
}
