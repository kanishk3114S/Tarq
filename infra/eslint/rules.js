const RAW_COLOR = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b|\b(?:rgb|hsl|oklch|lab)a?\(/i;
const ARBITRARY = /-\[(?:#|-?[\d.]+px|rgb|hsl|oklch)/i;

const report = (context, node, text) => {
  if (RAW_COLOR.test(text) && !/^#[a-z][\w-]*$/i.test(text)) context.report({ node, messageId: 'color' });
  if (ARBITRARY.test(text)) context.report({ node, messageId: 'arbitrary' });
};

/** Colours and pixel values belong in tokens.css, nowhere else (DS-02). */
export const noRawValues = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      color: 'Use a colour token from styles/tokens.css (DS-02).',
      arbitrary: 'Use a size or colour token, not an arbitrary value (DS-02).',
    },
  },
  create: (context) => ({
    Literal: (node) => typeof node.value === 'string' && report(context, node, node.value),
    TemplateElement: (node) => report(context, node, node.value.raw),
  }),
};

const TEXT_PROPS = new Set([
  'alt',
  'aria-label',
  'aria-description',
  'title',
  'placeholder',
  'label',
  'helper',
  'error',
]);

/** Words people read live in messages/en.json, so they can be reviewed and translated. */
export const noLiteralCopy = {
  meta: { type: 'problem', schema: [], messages: { copy: 'Move this text to messages/en.json.' } },
  create: (context) => ({
    JSXText: (node) => /\p{L}/u.test(node.value) && context.report({ node, messageId: 'copy' }),
    JSXAttribute: (node) =>
      TEXT_PROPS.has(node.name.name) &&
      node.value?.type === 'Literal' &&
      /\p{L}/u.test(String(node.value.value)) &&
      context.report({ node, messageId: 'copy' }),
  }),
};

/** Every exported function in shared code says what it is for. */
export const documentedExports = {
  meta: { type: 'suggestion', schema: [], messages: { missing: 'Add a JSDoc comment to this export.' } },
  create: (context) => ({
    ExportNamedDeclaration: (node) => {
      const kind = node.declaration?.type;
      if (kind !== 'FunctionDeclaration' && kind !== 'ClassDeclaration') return;
      const comment = context.sourceCode.getCommentsBefore(node).at(-1);
      if (comment?.type !== 'Block' || !comment.value.startsWith('*')) context.report({ node, messageId: 'missing' });
    },
  }),
};
