const entities: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const escape = (text: string) => text.replace(/[&<>"]/g, (letter) => entities[letter]);

export type Html = { html: string };
type Part = Html | string | number | false | null | readonly Html[];

const render = (part: Part): string => {
  if (part === false || part === null) return '';
  if (typeof part === 'string' || typeof part === 'number') return escape(String(part));
  return 'html' in part ? part.html : part.map(({ html }) => html).join('');
};

export const html = (strings: TemplateStringsArray, ...parts: readonly Part[]): Html => ({
  html: strings.reduce((page, text, index) => page + text + (index < parts.length ? render(parts[index]) : ''), ''),
});

export const trusted = (text: string): Html => ({ html: text });

export const jsonLd = (data: unknown): Html =>
  trusted(`<script type="application/ld+json">${JSON.stringify(data).replaceAll('<', '\\u003c')}</script>`);
