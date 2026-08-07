import { useEffect, useLayoutEffect, useRef } from 'react';
import { EditorView } from '@codemirror/view';
import { createEditorState } from './setup.ts';
import { setAnnotations } from './decorations.ts';
import type { EditorAnnotations } from './decorations.ts';

interface MathEditorProps {
  readonly initialDoc: string;
  readonly annotations: EditorAnnotations;
  onChange(source: string): void;
  onCursor(offset: number): void;
  /** Set by the parent to replace the document, e.g. loading an example. */
  readonly replaceWith?: { source: string; nonce: number } | undefined;
}

/**
 * React wrapper around CodeMirror.
 *
 * CodeMirror owns the document; React owns everything around it. The editor is
 * deliberately *not* a controlled component — round-tripping every keystroke
 * through React state would add a render to the typing path and fight
 * CodeMirror's own transaction model over selection and undo history. Instead
 * the view is created once, edits flow outward through `onChange`, and the only
 * thing flowing back in is decorations.
 */
export function MathEditor({
  initialDoc,
  annotations,
  onChange,
  onCursor,
  replaceWith,
}: MathEditorProps): React.JSX.Element {
  const host = useRef<HTMLDivElement | null>(null);
  const view = useRef<EditorView | null>(null);

  // Callbacks are read through refs so a new closure identity on the parent's
  // render never tears down and rebuilds the editor.
  const handlers = useRef({ onChange, onCursor });
  handlers.current = { onChange, onCursor };

  useLayoutEffect(() => {
    if (!host.current) return;
    const instance = new EditorView({
      state: createEditorState(initialDoc, {
        onChange: (source) => handlers.current.onChange(source),
        onCursor: (offset) => handlers.current.onCursor(offset),
      }),
      parent: host.current,
    });
    view.current = instance;
    instance.focus();

    return () => {
      instance.destroy();
      view.current = null;
    };
    // Deliberately created once, with no dependencies. `initialDoc` is an
    // initial value rather than a binding — re-running this effect would
    // destroy and rebuild the view, losing selection and undo history on every
    // parent render. Later document replacement goes through `replaceWith`.
  }, []);

  // Push decorations in as an effect, so the compile result and the document
  // stay in the same frame.
  useEffect(() => {
    const instance = view.current;
    if (!instance) return;
    instance.dispatch({ effects: setAnnotations.of(annotations) });
  }, [annotations]);

  useEffect(() => {
    const instance = view.current;
    if (!instance || !replaceWith) return;
    instance.dispatch({
      changes: { from: 0, to: instance.state.doc.length, insert: replaceWith.source },
      selection: { anchor: replaceWith.source.length },
    });
    instance.focus();
  }, [replaceWith]);

  return <div className="mt-editor-host" ref={host} />;
}
