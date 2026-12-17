// maths notation in plain UI text: "P_ij" and "N_i(u)" are typed with an underscore and shown with a real
// subscript (P with i,j below it), as in the Formulas panel. Only a single letter followed by one or two
// lower-case index letters counts, so names like E_START are left alone.

export interface TextPart { text: string; sub?: string }

const SUBSCRIPT = /\b([A-Za-z])_([a-z]{1,2})\b/g;

// splits text into plain runs and subscripts: "P_ij moves" -> "P", sub "i,j", " moves"
export function subscriptParts(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;
  for (const m of text.matchAll(SUBSCRIPT)) {
    const start = m.index!;
    parts.push({ text: text.slice(last, start) + m[1] });
    parts.push({ text: '', sub: m[2].split('').join(',') });
    last = start + m[0].length;
  }
  parts.push({ text: text.slice(last) });
  // merge the empty runs away; keep a sub on its own part
  return parts.filter((p) => p.sub !== undefined || p.text !== '');
}

// fills an element with the text, subscripts as <sub> (text nodes only, so no markup from the text is ever parsed)
export function setTextWithSubscripts(element: HTMLElement, text: string): void {
  element.replaceChildren(...subscriptParts(text).map((p) => {
    if (p.sub === undefined) return document.createTextNode(p.text);
    const sub = document.createElement('sub');
    sub.textContent = p.sub;
    return sub;
  }));
}
