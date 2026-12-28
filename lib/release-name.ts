/** Suggests the next release name: "v1.3" → "v1.4"; "Release 7" → "Release 8"; nothing to go on → "v1.0". */
export function nextReleaseName(names: string[]) {
  for (const name of [...names].reverse()) {
    const m = name.match(/^(.*?)(\d+)(\D*)$/);
    if (m) return `${m[1]}${Number(m[2]) + 1}${m[3]}`;
  }
  return "v1.0";
}
