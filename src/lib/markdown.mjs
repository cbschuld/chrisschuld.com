import { visit } from 'unist-util-visit';

// Kramdown inline attribute lists like `{: .right}` don't exist in
// CommonMark. Drop them so they don't render as literal text.
export function remarkStripKramdownAttrs() {
  const IAL = /\{:\s*[^}]*\}/g;
  return (tree) => {
    visit(tree, 'text', (node, index, parent) => {
      IAL.lastIndex = 0;
      const m = node.value.match(/\{:\s*([^}]*)\}/);
      if (!m) return;
      // `![img](..){: .right}` floats the image right, as it did on Jekyll.
      const prev = parent?.children?.[index - 1];
      const classes = [...m[1].matchAll(/\.([\w-]+)/g)].map((x) => x[1]);
      if (prev?.type === 'image' && classes.length) {
        prev.data = { ...(prev.data ?? {}), hProperties: { className: classes } };
      }
      node.value = node.value.replace(IAL, '');
    });
  };
}

const AFFILIATE = /(^https?:\/\/)?(amzn\.to|(www\.)?amazon\.[a-z.]+)\//i;

// Amazon links are affiliate links: Google asks for rel="sponsored".
// Old posts also open many links in new tabs; make those safe.
export function rehypeLinks() {
  return (tree) => {
    visit(tree, 'element', (node) => {
      if (node.tagName !== 'a') return;
      const href = String(node.properties?.href ?? '');
      const rel = new Set(String(node.properties.rel ?? '').split(/[\s,]+/).filter(Boolean));
      if (AFFILIATE.test(href)) {
        rel.add('sponsored');
        rel.add('nofollow');
      }
      if (node.properties.target === '_blank') rel.add('noopener');
      if (rel.size) node.properties.rel = [...rel];
    });
  };
}
