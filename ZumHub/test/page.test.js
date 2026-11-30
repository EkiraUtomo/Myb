const { test } = require('node:test');
const assert = require('node:assert/strict');
const { putFile, makeReq, makeRes } = require('./helpers');

putFile('locker/settings.json', {
    v: 5,
    seo: { title: 'Zum Test', description: 'a description with <tag> & ampersand' },
    hero: {
        name: 'Tester',
        tag: 'Unit Tester',
        bio: 'bio <b>bold</b> & plain',
        extraButtons: [{ label: 'Go', url: 'https://a.test/start', style: 'primary' }],
    },
    links: [
        { id: 'discord', title: 'Discord', sub: 'chat', url: 'https://discord.test/invite', icon: 'discord', color: '#7b8cff', size: 'lg', enabled: true, hero: true, nav: true },
    ],
    projects: [{ title: 'Proj One', desc: 'does things', url: 'https://p.test/one', tags: ['luau', 'ui'] }],
    profile: { show: true, topLeft: 'TL', topRight: 'TR', handle: 'handle', mark: 'MK', rows: [{ label: 'role', value: 'tester' }] },
    stats: { show: true, items: [{ n: '9', l: 'tests' }] },
    layout: { sections: [{ id: 'projects', title: 'Work', enabled: true }, { id: 'links', title: 'Links', enabled: true }], linkStyle: 'bento', embed: { enabled: true, user: 'ZumHub' } },
    codeWindow: { show: true, file: 'test.lua' },
    footer: { left: 'Left Foot', right: 'Right Foot', showClock: true },
});

const page = require('../api/page');
const internals = page._internals;

function decodeEntities(text) {
    return text
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&');
}

test('home page is server-rendered from settings', async () => {
    const res = makeRes();
    await page(makeReq({ headers: { host: 'zumhub.test', 'x-forwarded-proto': 'https' } }), res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.headers['x-zumhub-render'], 'ssr');
    assert.match(res.headers['cache-control'], /s-maxage=60/);

    const html = res.body;
    assert.match(html, /<title>Zum Test<\/title>/);
    assert.match(html, /name="description" content="a description with &lt;tag&gt; &amp; ampersand"/);
    assert.match(html, /property="og:title" content="Zum Test"/);

    // hero + slots, with the name split into the display <em> tail
    assert.ok(html.includes('<!--z:name-->Test<em>er</em><!--/z:name-->'), 'hero name slot');
    assert.ok(html.includes('bio &lt;b&gt;bold&lt;/b&gt; &amp; plain'), 'escaped bio');
    assert.ok(html.includes('<!--z:tag-->Unit Tester<!--/z:tag-->'), 'tag slot');
    assert.ok(html.includes('<!--z:win-file-->test.lua<!--/z:win-file-->'), 'code window file');
    assert.ok(html.includes('<!--z:footer-left-->Left Foot<!--/z:footer-left-->'), 'footer slot');

    // links, projects, stats and profile are real markup before JS runs
    assert.ok(html.includes('https://discord.test/invite'), 'link card href');
    assert.ok(html.includes('class="card reveal in card-lg"'), 'bento large card');
    assert.ok(html.includes('https://p.test/one'), 'project href');
    assert.ok(html.includes('<div class="st-l">tests</div>'), 'stat item');
    assert.ok(html.includes('<!--z:idc-rows--><div><dt>role</dt><dd>tester</dd></div><!--/z:idc-rows-->'), 'profile rows');
    assert.match(html, /<section class="section" id="projects">/, 'projects section visible');
    assert.ok(html.includes('https://rscripts.net/api/embed/user/ZumHub?theme=dark'), 'embed image');

    // assets are hashed, meta image is not
    assert.match(html, /\/assets\/home\.css\?v=[0-9a-f]{10}/);
    assert.match(html, /\/assets\/ui\.css\?v=[0-9a-f]{10}/);
    assert.match(html, /\/assets\/home\.js\?v=[0-9a-f]{10}/);
    assert.ok(html.includes('content="https://zumhub.test/assets/og.jpg"'));

    // hydration seed carries the same settings
    const seed = html.match(/<template id="zh-settings">([\s\S]*?)<\/template>/);
    assert.ok(seed, 'settings template present');
    const parsed = JSON.parse(decodeEntities(seed[1]));
    assert.equal(parsed.v, 5);
    assert.equal(parsed.hero.name, 'Tester');
    assert.equal(parsed.links[0].url, 'https://discord.test/invite');
});

test('hostile settings are escaped, never injected', () => {
    const template = '<title>x</title><!--z:name-->default<!--/z:name-->' +
        '<div class="cards" id="cards"><!--z:cards--><!--/z:cards--></div>' +
        '<template id="zh-settings"><!--z:settings-->{}</template>';
    const out = internals.renderPage(template, {
        v: 5,
        hero: { name: '<img src=x onerror=alert(1)>' },
        links: [{ id: 'x', title: '<script>alert(1)</script>', sub: '"><b>', url: 'javascript:alert(1)', icon: 'link', enabled: true }],
        extraCards: [{ title: '<svg onload=alert(1)>', sub: '', url: 'https://ok.test/a"onmouseover="x', icon: 'star' }],
        projects: [{ title: '</div><script>x</script>', desc: '<img>', url: 'https://ok.test/p', tags: ['<b>'] }],
    });
    assert.ok(!/<img src=x/.test(out));
    assert.ok(!/<script>alert/.test(out));
    assert.ok(!/javascript:/.test(out));
    assert.ok(out.includes('&lt;img src=x onerror=alert('));
    assert.ok(out.includes('href="https://ok.test/a&quot;onmouseover=&quot;x"'));
});

test('a template failure serves the branded fallback instead of the raw shell', async () => {
    const original = internals.loadTemplate;
    internals.loadTemplate = () => null;
    try {
        const res = makeRes();
        await page(makeReq(), res);
        assert.equal(res.statusCode, 503);
        assert.match(res.headers['cache-control'], /no-store/);
        assert.match(res.body, /Back in a<span>\.<\/span>/);
        assert.ok(!res.body.includes('<!--z:'));
    } finally {
        internals.loadTemplate = original;
    }
});

test('asset hashing is stable and only rewrites src/href attributes', () => {
    const input = '<link href="/assets/home.css"><script src="/assets/home.js"></script>' +
        '<meta property="og:image" content="https://x.test/assets/og.jpg">' +
        '<img src="/assets/missing-file.png">';
    const once = internals.versionAssets(input);
    const twice = internals.versionAssets(input);
    assert.equal(once, twice);
    assert.match(once, /href="\/assets\/home\.css\?v=[0-9a-f]{10}"/);
    assert.match(once, /src="\/assets\/home\.js\?v=[0-9a-f]{10}"/);
    assert.ok(once.includes('content="https://x.test/assets/og.jpg"'), 'meta untouched');
    assert.ok(once.includes('src="/assets/missing-file.png"'), 'unknown asset untouched');
});
