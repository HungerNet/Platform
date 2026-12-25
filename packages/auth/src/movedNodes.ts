/**
 * Browsers that translate a page put its texts into `<font>` elements of their own. React doesn't
 * know, and taking such a text away later throws ("The node to be removed is not a child of this
 * node"), which replaces the whole page with an error. These versions cope with moved nodes:
 * https://github.com/facebook/react/issues/11538
 */
export function tolerateMovedNodes(prototype: Node = Node.prototype): () => void {
  const { removeChild, insertBefore } = prototype;

  prototype.removeChild = function <T extends Node>(this: Node, child: T): T {
    if (child.parentNode === this) return removeChild.call(this, child) as T;
    // Moved further down: take it from there. Gone already: that's what was asked for.
    if (child.parentNode && this.contains(child)) removeChild.call(child.parentNode, child);
    return child;
  };

  prototype.insertBefore = function <T extends Node>(this: Node, node: T, before: Node | null): T {
    // The part of this element that `before` is in now; without one, the end.
    let next = before;
    while (next && next.parentNode !== this) next = next.parentNode;
    return insertBefore.call(this, node, next) as T;
  };

  return () => {
    prototype.removeChild = removeChild;
    prototype.insertBefore = insertBefore;
  };
}
