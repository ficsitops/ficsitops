export function matchScore(label: string, query: string): number | null {
  const name = label.toLowerCase(),
    typed = query.trim().toLowerCase();
  if (!typed) return 0;
  if (name.startsWith(typed)) return 0;
  const words = name.split(/[\s:,()-]+/).filter(Boolean);
  if (words.some((word) => word.startsWith(typed))) return 1;
  if (
    words
      .map((word) => word[0])
      .join('')
      .startsWith(typed.replaceAll(' ', ''))
  )
    return 2;
  if (name.includes(typed)) return 3;
  const parts = typed.split(/\s+/);
  if (parts.length > 1 && parts.every((part) => words.some((word) => word.startsWith(part)))) return 4;
  return null;
}
