import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { compile } from '../core/pipeline/compile.ts';
import type { CompileResult } from '../core/pipeline/compile.ts';
import { countNodes } from '../core/ast/visitor.ts';
import { MathEditor } from '../editor/MathEditor.tsx';
import { STARTER_EXAMPLES } from '../editor/completions.ts';
import { MathSheet } from './components/MathSheet.tsx';
import { IssueList } from './components/IssueList.tsx';
import { Interpretations } from './components/Interpretations.tsx';
import { StatusBar } from './components/StatusBar.tsx';
import { Toolbar } from './components/Toolbar.tsx';
import {
  loadDocument,
  loadResolutions,
  loadTheme,
  pushHistory,
  saveDocument,
  saveResolutions,
  saveTheme,
} from './storage.ts';
import type { Theme } from './storage.ts';

const DEFAULT_SOURCE = 'integral from zero to infinity of x squared e to the minus x dx';

export function App(): React.JSX.Element {
  const [initialDoc] = useState(() => loadDocument() ?? DEFAULT_SOURCE);
  const [source, setSource] = useState(initialDoc);
  const [resolutions, setResolutions] = useState<Map<string, string>>(() => loadResolutions());
  const [theme, setTheme] = useState<Theme>(() => loadTheme());
  const [replaceWith, setReplaceWith] = useState<{ source: string; nonce: number }>();
  const nonce = useRef(0);

  /**
   * The whole compile, synchronously, on every keystroke.
   *
   * There is no debounce and no worker. The pipeline runs in well under a
   * millisecond on realistic input (see docs/PERFORMANCE.md), so deferring the
   * work could only make the preview later than it needs to be. `useMemo` keeps
   * it from re-running when an unrelated piece of state changes.
   */
  const result: CompileResult = useMemo(
    () => compile(source, { resolutions }),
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
  useEffect(() => {
    if (result.partial || source.trim().length === 0) return;
    const timer = setTimeout(() => {
      pushHistory({ source, latex: result.latex, at: Date.now() });
    }, 1500);
    return () => clearTimeout(timer);
  }, [source, result.partial, result.latex]);

  const resolve = useCallback((signature: string, choiceId: string) => {
    setResolutions((previous) => {
      const next = new Map(previous);
      next.set(signature, choiceId);
      saveResolutions(next);
      return next;
    });
  }, []);

  const loadExample = useCallback((example: string) => {
    nonce.current += 1;
    setSource(example);
    setReplaceWith({ source: example, nonce: nonce.current });
  }, []);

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

  return (
    <div className="mt-app">
      <header className="mt-titlebar">
        <h1 className="mt-wordmark">
          Math<em>Typer</em>
        </h1>
        <span className="mt-tagline">Write mathematics in English. Get LaTeX.</span>
        <Toolbar
          latex={result.latex}
          source={source}
          theme={theme}
          onToggleTheme={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
        />
      </header>

      <main className="mt-main">
        <section className="mt-pane mt-pane--source" aria-label="Source">
          <h2 className="mt-label">Source</h2>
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
              source={source}
              resolutions={resolutions}
              onResolve={resolve}
            />
            <IssueList diagnostics={visibleIssues} source={source} />

            <h2 className="mt-label">Try</h2>
            <div className="mt-examples">
              {STARTER_EXAMPLES.map((example) => (
                <button
                  key={example.label}
                  type="button"
                  className="mt-example"
                  onClick={() => loadExample(example.source)}
                >
                  {example.label}
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="mt-pane mt-pane--output" aria-label="Rendered output">
          <div className="mt-output-inner">
            <h2 className="mt-label">Rendered</h2>
            <div className="mt-sheet-frame">
              <MathSheet latex={result.latex} empty={source.trim().length === 0} />
            </div>

            <h2 className="mt-label">
              LaTeX
              <span className="mt-label-count">{result.latex.length} chars</span>
            </h2>
            <div className="mt-latex-frame">
              <pre className="mt-latex">
                {result.latex.length > 0 ? (
                  result.latex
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
        nodes={countNodes(result.ast)}
        tokens={result.tokens.length - 1}
        diagnostics={result.diagnostics}
        ambiguities={unresolved.length}
        partial={result.partial}
      />
    </div>
  );
}
