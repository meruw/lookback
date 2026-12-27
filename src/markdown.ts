// Text that other people wrote, on its way into an issue. It has to stay text there: no link, no
// picture, no call to somebody, no mention of another issue.
/** Splits a word for GitHub, and looks like nothing to people. */
const GAP = '\u200b';

export const plain = (text: string) =>
  text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/&/g, '&amp;')
    .replace(/[\\`*_{}[\]<>()+!|~]/g, c => `\\${c}`)
    .replace(/[@#]/g, c => c + GAP)
    .replace(/:\/\//g, `:${GAP}//`)
    .replace(/\bwww\./gi, w => `${w.slice(0, 3)}${GAP}.`)
    .replace(/\bGH-(?=\d)/gi, w => `${w}${GAP}`);
