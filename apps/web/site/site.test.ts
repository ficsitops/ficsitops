import assert from 'node:assert/strict';
import { test } from 'node:test';
import { slugOf } from './catalog.ts';
import { html, jsonLd } from './html.ts';
import { sitemap } from './item-pages.ts';

test('page addresses use plain lower-case words', () => {
  assert.equal(slugOf('Turbo Motor'), 'turbo-motor');
  assert.equal(slugOf('SAM Fluctuator'), 'sam-fluctuator');
  assert.equal(slugOf("Hog's  Remains - Old"), 'hogs-remains-old');
});

test('text is escaped and nested markup is kept', () => {
  assert.equal(
    html`<p title="${'"a"'}">${'<b>'}${html`<i>${1}</i>`}${false}</p>`.html,
    '<p title="&quot;a&quot;">&lt;b&gt;<i>1</i></p>',
  );
  assert.ok(!jsonLd({ name: '</script>' }).html.slice(0, -9).includes('</script>'));
});

test('the sitemap lists full addresses', () => {
  assert.match(sitemap(['/items/']), /<loc>https:\/\/ficsitops\.app\/items\/<\/loc>/);
});
