const FIELD_LINE = /^\s*[A-Za-z][A-Za-z ]*:\s*/;

/** Returns atlas page image names in declaration order. */
export function parseAtlasPages(atlas: string): string[] {
  const lines = atlas.replace(/\r\n?/g, "\n").split("\n");
  const pages: string[] = [];
  let expectPage = true;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      expectPage = true;
      continue;
    }
    if (expectPage && !FIELD_LINE.test(line)) {
      pages.push(line);
      expectPage = false;
    }
  }
  return [...new Set(pages)];
}

