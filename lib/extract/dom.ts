import { clean, oneLine } from '../text';

/** innerText keeps line breaks the way the user sees them; textContent is the fallback (tests, hidden nodes). */
export function textOf(el: Element | null | undefined): string {
  if (!el) return '';
  const html = el as HTMLElement;
  return clean(html.innerText || el.textContent || '');
}

export function first(root: ParentNode, selectors: string[]): Element | null {
  for (const sel of selectors) {
    try {
      const el = root.querySelector(sel);
      if (el && oneLine(el.textContent)) return el;
    } catch {
      /* invalid selector in this browser; try the next one */
    }
  }
  return null;
}

export function firstText(root: ParentNode, selectors: string[]): string {
  return oneLine(textOf(first(root, selectors)));
}

export function allTexts(root: ParentNode, selector: string): string[] {
  try {
    return [...root.querySelectorAll(selector)].map((el) => oneLine(el.textContent)).filter(Boolean);
  } catch {
    return [];
  }
}

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'TITLE']);

/**
 * Elements whose own text passes the test, in page order. Looks at text, not tags or
 * class names, so it keeps working when a site ships a redesign with scrambled classes.
 */
export function elementsWithText(root: ParentNode, test: (text: string) => boolean, limit = 5): Element[] {
  const start = root as Node;
  const doc = start.ownerDocument ?? (start as Document);
  const found: Element[] = [];
  const walker = doc.createTreeWalker(start, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n && found.length < limit; n = walker.nextNode()) {
    const el = n.parentElement;
    if (!el || SKIP_TAGS.has(el.tagName)) continue;
    const text = oneLine(n.nodeValue);
    if (text && text.length <= 300 && test(text)) found.push(el);
  }
  return found;
}

/** "… more" / "Show more" toggles that sit at the end of a collapsed description. */
const MORE_TOGGLE = /(?:\s*…\s*more|\s+(?:see|show) (?:more|less))\s*$/i;

/** Find the block that follows a heading such as "About the job". Survives class-name changes. */
export function sectionAfterHeading(root: ParentNode, heading: RegExp): string {
  for (const h of elementsWithText(root, (t) => t.length <= 40 && heading.test(t))) {
    const label = oneLine(h.textContent);
    let box: Element | null = h;
    for (let i = 0; i < 6 && box; i++) {
      const text = textOf(box);
      if (text.length - label.length > 150) return clean(text.replace(label, '').replace(MORE_TOGGLE, ''));
      box = box.parentElement;
    }
  }
  return '';
}

/** The smallest element that contains both. */
export function commonAncestor(a: Element, b: Element): Element | null {
  const seen = new Set<Element>();
  for (let e: Element | null = a; e; e = e.parentElement) seen.add(e);
  for (let e: Element | null = b; e; e = e.parentElement) if (seen.has(e)) return e;
  return null;
}

function depth(el: Element): number {
  let n = 0;
  for (let e = el.parentElement; e; e = e.parentElement) n++;
  return n;
}

/**
 * The candidate that shares the smallest container with the anchor. On a search page the
 * job title shows in the list and in the details pane; this picks the one next to "About the job".
 */
export function nearest(candidates: Element[], anchor: Element | null): Element | undefined {
  if (!anchor) return candidates[0];
  let best: Element | undefined;
  let bestDepth = -1;
  for (const c of candidates) {
    const shared = commonAncestor(c, anchor);
    const d = shared ? depth(shared) : -1;
    if (d > bestDepth) {
      best = c;
      bestDepth = d;
    }
  }
  return best;
}

/** Walk up from an element and return the closest ancestor matching a predicate. */
export function closestUp(el: Element | null, depth: number, test: (e: Element) => boolean): Element | null {
  let cur = el;
  for (let i = 0; i < depth && cur; i++) {
    if (test(cur)) return cur;
    cur = cur.parentElement;
  }
  return null;
}
