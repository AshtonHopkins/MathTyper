import {
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLine,
  highlightActiveLineGutter,
  drawSelection,
  placeholder,
  highlightSpecialChars,
  rectangularSelection,
  crosshairCursor,
} from '@codemirror/view';
import { EditorState } from '@codemirror/state';
import type { Extension } from '@codemirror/state';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import {
  autocompletion,
  completionKeymap,
  closeBrackets,
  closeBracketsKeymap,
} from '@codemirror/autocomplete';
import { bracketMatching } from '@codemirror/language';
import { annotationExtension } from './decorations.ts';
import { mathCompletions } from './completions.ts';

/**
 * The editor's extension set, assembled by hand rather than pulled from
 * `basicSetup`.
 *
 * `basicSetup` bundles a code-folding gutter, a search panel, a lint gutter and
 * a language-aware indent service — all of which cost bundle size and screen
 * space to solve problems a mathematics editor does not have. Composing
 * explicitly keeps what earns its place: history, selection, completion,
 * bracket matching, and our own compiler-driven decorations.
 */

export interface EditorCallbacks {
  onChange(source: string): void;
  /** Fired when the caret moves, so the UI can show what is under it. */
  onCursor(offset: number): void;
}

const editorTheme = EditorView.theme({
  '&': {
    fontSize: 'var(--mt-editor-size)',
    minHeight: '6rem',
  },
  '.cm-scroller': {
    fontFamily: 'var(--mt-mono)',
    lineHeight: '1.7',
    padding: '0.75rem 0 1.25rem',
  },
  '.cm-content': {
    caretColor: 'var(--mt-blue)',
    padding: '0',
  },
  '&.cm-focused': { outline: 'none' },
  '.cm-gutters': {
    backgroundColor: 'transparent',
    border: 'none',
    color: 'var(--mt-text-faint)',
    paddingRight: '0.75rem',
    userSelect: 'none',
  },
  '.cm-activeLineGutter': {
    backgroundColor: 'transparent',
    color: 'var(--mt-text-muted)',
  },
  '.cm-activeLine': { backgroundColor: 'var(--mt-active-line)' },
  '.cm-cursor, .cm-dropCursor': { borderLeftWidth: '2px', borderLeftColor: 'var(--mt-blue)' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
    backgroundColor: 'var(--mt-selection)',
  },
  '.cm-tooltip': {
    backgroundColor: 'var(--mt-surface-raised)',
    border: '1px solid var(--mt-rule)',
    borderRadius: '2px',
    boxShadow: 'var(--mt-shadow-pop)',
    fontFamily: 'var(--mt-mono)',
    fontSize: '0.8125rem',
  },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li': {
    padding: '0.25rem 0.6rem',
    color: 'var(--mt-text)',
  },
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]': {
    backgroundColor: 'var(--mt-blue)',
    color: 'var(--mt-on-accent)',
  },
  '.cm-completionDetail': {
    color: 'var(--mt-text-faint)',
    fontStyle: 'normal',
    marginLeft: '1rem',
    fontSize: '0.75rem',
  },
  '.cm-placeholder': { color: 'var(--mt-text-faint)', fontStyle: 'normal' },
});

export function createExtensions(callbacks: EditorCallbacks): Extension[] {
  return [
    lineNumbers(),
    highlightActiveLineGutter(),
    highlightActiveLine(),
    highlightSpecialChars(),
    history(),
    drawSelection(),
    rectangularSelection(),
    crosshairCursor(),
    closeBrackets(),
    bracketMatching(),
    autocompletion({
      override: [mathCompletions],
      activateOnTyping: true,
      // The compiler already renders partial input, so an aggressive popup
      // would fight the preview for the user's attention.
      maxRenderedOptions: 12,
      icons: false,
    }),
    keymap.of([
      ...closeBracketsKeymap,
      ...defaultKeymap,
      ...historyKeymap,
      ...completionKeymap,
      indentWithTab,
    ]),
    EditorView.lineWrapping,
    placeholder('Write mathematics in plain English…'),
    annotationExtension,
    editorTheme,
    EditorView.updateListener.of((update) => {
      if (update.docChanged) callbacks.onChange(update.state.doc.toString());
      if (update.selectionSet || update.docChanged) {
        callbacks.onCursor(update.state.selection.main.head);
      }
    }),
  ];
}

export function createEditorState(doc: string, callbacks: EditorCallbacks): EditorState {
  return EditorState.create({ doc, extensions: createExtensions(callbacks) });
}
