import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gamePageMeta, pageWithMeta, previewImage, videoPageMeta } from '../scripts/lib/site-pages.js';
import { contentVersion, versionModuleImports, versionPageAssets } from '../scripts/lib/asset-versions.js';

const TEMPLATE = `<!doctype html>
<html>
<head>
    <meta charset="utf-8">
    <title>TfwNoSub</title>
    <meta name="description" content="Site description">
    <meta property="og:title" content="TfwNoSub">
    <meta name="theme-color" content="#000">
</head>
<body></body>
</html>`;

test('a page gets its own preview tags in place of the site ones', () => {
    const html = pageWithMeta(TEMPLATE, { title: 'Trailer "A" & $1', description: 'Desc', image: 'https://img/x.jpg', base: '../../' });

    assert.match(html, /<meta charset="utf-8">\n {4}<base href="\.\.\/\.\.\/">/);
    assert.match(html, /<title>Trailer &quot;A&quot; &amp; \$1<\/title>/);
    assert.match(html, /<meta property="og:title" content="Trailer &quot;A&quot; &amp; \$1">/);
    assert.match(html, /<meta property="og:image" content="https:\/\/img\/x.jpg">/);
    assert.match(html, /<meta name="twitter:card" content="summary_large_image">/);
    assert.match(html, /<meta name="theme-color" content="#000">/);
    assert.equal(html.match(/og:title/g).length, 1);
    assert.equal(html.match(/name="description"/g).length, 1);
    assert.doesNotMatch(html, /Site description/);
});

test('without an image there is no large preview card', () => {
    const html = pageWithMeta(TEMPLATE, { title: 'T', description: 'D', image: null });

    assert.doesNotMatch(html, /og:image|twitter:card|<base/);
});

test('game and video pages describe their voice languages', () => {
    assert.equal(
        gamePageMeta({ name: 'Genshin Impact', pairCount: 12, languages: ['jp', 'kr', 'cn'] }, null).description,
        '12 videos with the Japanese, Korean or Chinese voice, kept in sync.',
    );
    const pair = { picture: { title: 'Trailer' }, voices: { cn: {}, jp: {} } };
    const meta = videoPageMeta(pair, 'Genshin Impact', ['jp', 'kr', 'cn'], 'img');
    assert.deepEqual(meta, { title: 'Trailer', description: 'Genshin Impact, with the Japanese or Chinese voice.', image: 'img' });
});

test('the large thumbnail is used only when the catalog found one', () => {
    assert.equal(previewImage('abc', true), 'https://i.ytimg.com/vi/abc/maxresdefault.jpg');
    assert.equal(previewImage('abc', false), 'https://i.ytimg.com/vi/abc/hqdefault.jpg');
    assert.equal(previewImage('abc', undefined), 'https://i.ytimg.com/vi/abc/hqdefault.jpg');
});

test('app files are requested with their version, external ones untouched', () => {
    const html = [
        '<link rel="icon" href="favicon.svg" type="image/svg+xml">',
        '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=X">',
        '<link rel="stylesheet" href="style.css">',
        '<script type="module" src="js/main.js"></script>',
        '<a class="brand" href="./">home</a>',
    ].join('\n');

    assert.equal(versionPageAssets(html, 'abc'), [
        '<link rel="icon" href="favicon.svg?v=abc" type="image/svg+xml">',
        '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=X">',
        '<link rel="stylesheet" href="style.css?v=abc">',
        '<script type="module" src="js/main.js?v=abc"></script>',
        '<a class="brand" href="./">home</a>',
    ].join('\n'));
});

test('module imports carry the same version as the page', () => {
    const source = "import { a } from './url.js';\nimport {\n    b,\n} from \"../x/y.js\";\nconst s = 'from ./z.js';";

    assert.equal(
        versionModuleImports(source, 'abc'),
        "import { a } from './url.js?v=abc';\nimport {\n    b,\n} from \"../x/y.js?v=abc\";\nconst s = 'from ./z.js';",
    );
});

test('the version changes only with the contents', () => {
    assert.equal(contentVersion(['a', 'b']), contentVersion(['a', 'b']));
    assert.notEqual(contentVersion(['a', 'b']), contentVersion(['a', 'c']));
});
