/**
 * The advance of every glyph of the UI's monospaced face, in em. Read from the font files in
 * `apps/web/src/styles/fonts` (600 units of 1,000, both weights). It is what lets the layout
 * size a line of text without a page to measure it on (M3 decision 10).
 */
export const advance = 0.6;

/** How wide a line of monospaced text is, in pixels. */
export const textWidth = (text: string, fontSize: number): number =>
  Array.from(text).length * fontSize * advance;

/** How many monospaced characters fit in a width. At least one, so that a wrap always ends. */
export const columnsIn = (width: number, fontSize: number): number =>
  Math.max(1, Math.floor(width / (fontSize * advance)));

/**
 * The text broken into lines of at most `columns` characters, at its spaces. A word longer than
 * a line is cut. No text gives no line.
 */
export const wrap = (text: string, columns: number): ReadonlyArray<string> => {
  const width = Math.max(1, Math.floor(columns));
  const lines: Array<string> = [];
  let line = "";
  for (const word of text.split(/\s+/u).filter((each) => each !== "")) {
    let rest = Array.from(word);
    const joined = line === "" ? word : `${line} ${word}`;
    if (Array.from(joined).length <= width) {
      line = joined;
    } else {
      if (line !== "") {
        lines.push(line);
      }
      while (rest.length > width) {
        lines.push(rest.slice(0, width).join(""));
        rest = rest.slice(width);
      }
      line = rest.join("");
    }
  }
  return line === "" ? lines : [...lines, line];
};
