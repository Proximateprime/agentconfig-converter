import { h } from './dom';

interface TreeNode {
  name: string;
  path: string;
  isFile: boolean;
  children: Map<string, TreeNode>;
}

function buildTree(paths: string[]): TreeNode {
  const root: TreeNode = { name: '', path: '', isFile: false, children: new Map() };
  for (const path of paths) {
    const segments = path.split('/');
    let node = root;
    let acc = '';
    segments.forEach((segment, i) => {
      acc = acc ? `${acc}/${segment}` : segment;
      const isFile = i === segments.length - 1;
      let child = node.children.get(segment);
      if (!child) {
        child = { name: segment, path: acc, isFile, children: new Map() };
        node.children.set(segment, child);
      }
      node = child;
    });
  }
  return root;
}

export function renderFileTree(
  paths: string[],
  selectedPath: string | undefined,
  onSelect: (path: string) => void
): HTMLElement {
  const root = buildTree(paths);
  const container = h('ul', { class: 'tree', role: 'tree' });

  function renderNode(node: TreeNode): HTMLElement {
    const li = h('li', { class: node.isFile ? 'tree-file' : 'tree-dir', role: 'treeitem' });
    if (node.isFile) {
      const btn = h(
        'button',
        {
          type: 'button',
          class: selectedPath === node.path ? 'tree-btn selected' : 'tree-btn',
          'aria-current': selectedPath === node.path,
          onclick: () => onSelect(node.path),
        },
        [node.name]
      );
      li.appendChild(btn);
    } else {
      li.appendChild(h('span', { class: 'tree-dir-label' }, [`${node.name}/`]));
      const childUl = h('ul', {});
      const sortedChildren = Array.from(node.children.values()).sort((a, b) => {
        if (a.isFile !== b.isFile) return a.isFile ? 1 : -1;
        return a.name.localeCompare(b.name);
      });
      for (const child of sortedChildren) childUl.appendChild(renderNode(child));
      li.appendChild(childUl);
    }
    return li;
  }

  const sortedRoots = Array.from(root.children.values()).sort((a, b) => {
    if (a.isFile !== b.isFile) return a.isFile ? 1 : -1;
    return a.name.localeCompare(b.name);
  });
  for (const child of sortedRoots) container.appendChild(renderNode(child));

  if (paths.length === 0) {
    container.appendChild(h('li', { class: 'tree-empty' }, ['No files yet.']));
  }

  return container;
}
