/**
 * One syntax palette for the editor (Monaco) and the board (Shiki), tuned to the app's tokens
 * (styles/index.css): calm, low-saturation colours on the dark panels.
 */
export const SYNTAX = {
  bg: '#0e1117',
  fg: '#e7eaf0',
  comment: '#5d6579',
  keyword: '#a99bff',
  string: '#7fd6a4',
  number: '#f5b84a',
  type: '#7cc4ff',
  fn: '#9bb3ff',
  punct: '#8a93a6',
  param: '#f2a7c3',
  tag: '#ff8f8f',
  attr: '#f5b84a',
};

/** TextMate theme for Shiki (board code blocks). Background stays transparent. */
export const SHIKI_THEME = {
  name: 'interview-dark',
  type: 'dark' as const,
  colors: { 'editor.background': '#00000000', 'editor.foreground': SYNTAX.fg },
  tokenColors: [
    {
      scope: ['comment', 'punctuation.definition.comment'],
      settings: { foreground: SYNTAX.comment, fontStyle: 'italic' },
    },
    {
      scope: [
        'keyword',
        'storage',
        'storage.type',
        'storage.modifier',
        'keyword.control',
        'variable.language',
        'keyword.operator.new',
        'keyword.other',
      ],
      settings: { foreground: SYNTAX.keyword },
    },
    {
      scope: ['string', 'punctuation.definition.string', 'string.template'],
      settings: { foreground: SYNTAX.string },
    },
    {
      scope: ['constant.numeric', 'constant.language', 'constant.character', 'constant.other'],
      settings: { foreground: SYNTAX.number },
    },
    {
      scope: [
        'entity.name.type',
        'entity.name.class',
        'support.class',
        'support.type',
        'entity.other.inherited-class',
        'storage.type.java',
        'storage.type.primitive',
      ],
      settings: { foreground: SYNTAX.type },
    },
    {
      scope: ['entity.name.function', 'support.function', 'meta.function-call'],
      settings: { foreground: SYNTAX.fn },
    },
    { scope: ['keyword.operator', 'punctuation', 'meta.brace'], settings: { foreground: SYNTAX.punct } },
    { scope: ['variable.parameter'], settings: { foreground: SYNTAX.param } },
    { scope: ['entity.name.tag'], settings: { foreground: SYNTAX.tag } },
    {
      scope: ['entity.other.attribute-name', 'meta.annotation', 'storage.type.annotation'],
      settings: { foreground: SYNTAX.attr },
    },
    { scope: ['markup.heading'], settings: { foreground: SYNTAX.fn, fontStyle: 'bold' } },
  ],
};

const hex = (c: string) => c.replace('#', '');

/** Monaco theme (monarch token names). */
export const MONACO_THEME = {
  base: 'vs-dark' as const,
  inherit: true,
  rules: [
    { token: '', foreground: hex(SYNTAX.fg) },
    { token: 'comment', foreground: hex(SYNTAX.comment), fontStyle: 'italic' },
    { token: 'keyword', foreground: hex(SYNTAX.keyword) },
    { token: 'string', foreground: hex(SYNTAX.string) },
    { token: 'number', foreground: hex(SYNTAX.number) },
    { token: 'constant', foreground: hex(SYNTAX.number) },
    { token: 'type', foreground: hex(SYNTAX.type) },
    { token: 'type.identifier', foreground: hex(SYNTAX.type) },
    { token: 'annotation', foreground: hex(SYNTAX.attr) },
    { token: 'delimiter', foreground: hex(SYNTAX.punct) },
    { token: 'operator', foreground: hex(SYNTAX.punct) },
    { token: 'tag', foreground: hex(SYNTAX.tag) },
    { token: 'attribute.name', foreground: hex(SYNTAX.attr) },
    { token: 'regexp', foreground: hex(SYNTAX.string) },
    { token: 'predefined', foreground: hex(SYNTAX.fn) },
  ],
  colors: {
    'editor.background': SYNTAX.bg,
    'editor.foreground': SYNTAX.fg,
    'editorLineNumber.foreground': '#3e4557',
    'editorLineNumber.activeForeground': '#8a93a6',
    'editor.lineHighlightBackground': '#ffffff06',
    'editor.lineHighlightBorder': '#00000000',
    'editor.selectionBackground': '#7c9cff40',
    'editor.inactiveSelectionBackground': '#7c9cff22',
    'editorCursor.foreground': '#9bb3ff',
    'editorIndentGuide.background1': '#1d2230',
    'editorIndentGuide.activeBackground1': '#2e3447',
    'editorWhitespace.foreground': '#2e3447',
    'editorWidget.background': '#181c25',
    'editorWidget.border': '#2e3447',
    'editorSuggestWidget.background': '#181c25',
    'editorSuggestWidget.selectedBackground': '#1f2430',
    'editorBracketMatch.background': '#7c9cff22',
    'editorBracketMatch.border': '#7c9cff66',
    'editorBracketHighlight.foreground1': '#9bb3ff',
    'editorBracketHighlight.foreground2': '#a99bff',
    'editorBracketHighlight.foreground3': '#7fd6a4',
    'scrollbarSlider.background': '#2e344766',
    'scrollbarSlider.hoverBackground': '#2e3447aa',
    'scrollbar.shadow': '#00000000',
    focusBorder: '#00000000',
  },
};
