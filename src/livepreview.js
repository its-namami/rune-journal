// Obsidian-style live preview: markdown markup is hidden and rendered,
// except inside the element the cursor is currently in.
import { ViewPlugin, Decoration, WidgetType } from '@codemirror/view';
import { syntaxTree } from '@codemirror/language';

class Bullet extends WidgetType {
  eq() { return true; }
  toDOM() { const s = document.createElement('span'); s.className = 'lp-bullet'; s.textContent = '•'; return s; }
}
class Rule extends WidgetType {
  eq() { return true; }
  toDOM() { const s = document.createElement('span'); s.className = 'lp-hr'; return s; }
}

const hide = Decoration.replace({});
const marks = {
  StrongEmphasis: Decoration.mark({ class: 'lp-strong' }),
  Emphasis: Decoration.mark({ class: 'lp-em' }),
  Strikethrough: Decoration.mark({ class: 'lp-strike' }),
  InlineCode: Decoration.mark({ class: 'lp-code' }),
};
// parent element whose range decides if its markup is revealed
const REVEAL = new Set(['StrongEmphasis', 'Emphasis', 'Strikethrough', 'InlineCode', 'ATXHeading1', 'ATXHeading2',
  'ATXHeading3', 'ATXHeading4', 'ATXHeading5', 'ATXHeading6', 'Blockquote', 'ListItem', 'HorizontalRule']);

function build(view) {
  const { state } = view;
  const sel = state.selection.ranges;
  const touches = (from, to) => sel.some(r => r.to >= from && r.from <= to);
  const lineTouch = (pos) => { const l = state.doc.lineAt(pos); return touches(l.from, l.to); };
  const out = [];
  for (const { from, to } of view.visibleRanges) {
    syntaxTree(state).iterate({
      from, to,
      enter(node) {
        const n = node.name;
        if (marks[n]) out.push(marks[n].range(node.from, node.to));
        const h = /^ATXHeading(\d)/.exec(n);
        if (h) out.push(Decoration.line({ class: `lp-h lp-h${h[1]}` }).range(state.doc.lineAt(node.from).from));
        if (n === 'Blockquote') {
          for (let p = node.from; p <= node.to;) { const l = state.doc.lineAt(p); out.push(Decoration.line({ class: 'lp-quote' }).range(l.from)); p = l.to + 1; }
        }
        if (n === 'HorizontalRule' && !lineTouch(node.from)) out.push(Decoration.replace({ widget: new Rule() }).range(node.from, node.to));

        const isMark = n === 'HeaderMark' || n === 'EmphasisMark' || n === 'CodeMark' || n === 'StrikethroughMark' || n === 'QuoteMark' || n === 'ListMark';
        if (!isMark) return;
        let parent = node.node.parent;
        while (parent && !REVEAL.has(parent.name)) parent = parent.parent;
        const block = n === 'HeaderMark' || n === 'QuoteMark' || n === 'ListMark';
        const shown = parent ? (block ? lineTouch(node.from) : touches(parent.from, parent.to)) : true;
        if (shown) return;
        if (n === 'ListMark') {
          const t = state.sliceDoc(node.from, node.to);
          if (/^[-*+]$/.test(t)) out.push(Decoration.replace({ widget: new Bullet() }).range(node.from, node.to));
          return;
        }
        let end = node.to;
        if ((n === 'HeaderMark' || n === 'QuoteMark') && state.sliceDoc(end, end + 1) === ' ') end++;
        if (end > node.from) out.push(hide.range(node.from, end));
      },
    });
  }
  return Decoration.set(out, true);
}

export const livePreview = ViewPlugin.fromClass(class {
  constructor(view) { this.decorations = build(view); }
  update(u) { if (u.docChanged || u.selectionSet || u.viewportChanged) this.decorations = build(u.view); }
}, { decorations: v => v.decorations });
