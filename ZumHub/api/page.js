const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { readSettings } = require('./_settings');

const DEFAULT_ORIGIN = 'https://zumhub.vercel.app';
const ASSET_ROOTS = [
    path.join(process.cwd(), 'assets'),
    path.join(__dirname, '..', 'assets'),
];

let template = null;
const versions = new Map();

function loadTemplate() {
    if (template) return template;
    for (const p of [path.join(process.cwd(), 'home', 'index.html'), path.join(__dirname, '..', 'home', 'index.html')]) {
        try { template = fs.readFileSync(p, 'utf8'); return template; } catch { /* try next */ }
    }
    return null;
}

function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function originOf(req) {
    const proto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim();
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim().toLowerCase();
    if ((proto === 'https' || proto === 'http') && /^[a-z0-9.-]+(:\d{1,5})?$/.test(host)) return `${proto}://${host}`;
    const env = String(process.env.PUBLIC_BASE_URL || '').trim().replace(/\/+$/, '');
    return /^https?:\/\/[a-z0-9.:-]+$/i.test(env) ? env : DEFAULT_ORIGIN;
}

function setMeta(html, attr, key, value) {
    const re = new RegExp(`(<meta\\s+${attr}="${key}"\\s+content=")[^"]*(")`, 'i');
    return html.replace(re, (_, a, b) => a + esc(value) + b);
}

function safeHref(value) {
    const u = String(value || '').trim();
    if (!u) return '';
    if (u.charAt(0) === '#' || (u.charAt(0) === '/' && u.charAt(1) !== '/')) return u;
    try {
        const p = new URL(u).protocol;
        return p === 'https:' || p === 'http:' || p === 'mailto:' ? u : '';
    } catch { return ''; }
}

function nameHtml(name) {
    const s = String(name || '').trim() || 'DoggoJr';
    if (s.length > 2) return `${esc(s.slice(0, -2))}<em>${esc(s.slice(-2))}</em>`;
    return esc(s);
}

function versionOf(file) {
    if (versions.has(file)) return versions.get(file);
    let hash = '';
    for (const root of ASSET_ROOTS) {
        try {
            hash = crypto.createHash('sha1').update(fs.readFileSync(path.join(root, file))).digest('hex').slice(0, 10);
            break;
        } catch { /* try next */ }
    }
    versions.set(file, hash);
    return hash;
}

// Every /assets/x reference gets a content hash so a deploy is visible immediately
// even though static assets stay cached. Unknown files are left untouched.
function versionAssets(html) {
    return html.replace(/((?:src|href)=")\/assets\/([A-Za-z0-9._-]+)(?!\?)/g, (match, attr, file) => {
        const v = versionOf(file);
        return v ? `${attr}/assets/${file}?v=${v}` : match;
    });
}

function slot(html, name, inner) {
    const re = new RegExp(`(<!--z:${name}-->)[\\s\\S]*?(<!--/z:${name}-->)`);
    return re.test(html) ? html.replace(re, (_, a, b) => a + inner + b) : html;
}

function setHidden(html, tag, id, hide) {
    const re = new RegExp(`<${tag}\\b[^>]*\\bid="${id}"[^>]*>`);
    return html.replace(re, tagText => {
        const current = /\shidden(?=[\s>])/.test(tagText);
        if (hide && !current) return tagText.slice(0, -1) + ' hidden>';
        if (!hide && current) return tagText.replace(/\shidden(?:="[^"]*")?/, '');
        return tagText;
    });
}

const ICONS = {
    link: '<path d="M10 13a5 5 0 0 0 7.07.07l2-2A5 5 0 0 0 12 4l-1.15 1.15"/><path d="M14 11a5 5 0 0 0-7.07-.07l-2 2A5 5 0 0 0 12 20l1.15-1.15"/>',
    star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
    code: '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>',
    gamepad: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 12h4m-2-2v4"/><circle cx="16" cy="12" r="1"/><circle cx="18" cy="10" r="1"/>',
    heart: '<path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>',
    discord: '<circle cx="9" cy="12" r="1.2"/><circle cx="15" cy="12" r="1.2"/><path d="M6 7c2-1 4-1.5 6-1.5S16 6 18 7c1.5 3 2 6 1.5 9-1.2.9-2.5 1.5-4 2l-1-1.6M6 7c-1.5 3-2 6-1.5 9 1.2.9 2.5 1.5 4 2l1-1.6"/>',
    youtube: '<rect x="2.5" y="5.5" width="19" height="13" rx="3.5"/><polygon points="10 9 15.5 12 10 15"/>',
    doc: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>',
    github: '<path d="M9 19c-5 1.5-5-2.5-7-3m14 6v-3.87a3.37 3.37 0 0 0-.94-2.61c3.14-.35 6.44-1.54 6.44-7A5.44 5.44 0 0 0 20 4.77 5.07 5.07 0 0 0 19.91 1S18.73.65 16 2.48a13.38 13.38 0 0 0-7 0C6.27.65 5.09 1 5.09 1A5.07 5.07 0 0 0 5 4.77a5.44 5.44 0 0 0-1.5 3.78c0 5.42 3.3 6.61 6.44 7A3.37 3.37 0 0 0 9 18.13V22"/>',
    globe: '<circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><polyline points="3 7 12 13 21 7"/>',
    music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
    bolt: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
};
const ARROW = '<line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/>';
const ARROW_UP = '<line x1="7" y1="17" x2="17" y2="7"/><polyline points="7 7 17 7 17 17"/>';

function icon(name) {
    return `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ICONS.link}</svg>`;
}

function cardHtml(item) {
    const href = safeHref(item.url);
    if (!href) return '';
    const external = /^https?:/i.test(href) ? ' target="_blank" rel="noopener noreferrer"' : '';
    const large = item.size === 'lg' ? ' card-lg' : '';
    return `<a class="card reveal in${large}" href="${esc(href)}"${external}>` +
        `<div class="card-ico">${icon(item.icon)}</div>` +
        `<div class="card-body"><div class="card-title">${esc(item.title)}</div>` +
        `<div class="card-sub">${esc(item.sub || '')}</div></div>` +
        `<div class="card-arr"><svg viewBox="0 0 24 24" aria-hidden="true">${ARROW}</svg></div></a>`;
}

function cardsHtml(s) {
    const items = [];
    (s.links || []).forEach(l => { if (l.enabled !== false) items.push(l); });
    (s.extraCards || []).forEach(c => items.push({ title: c.title, sub: c.sub, url: c.url, icon: c.icon, size: 'md' }));
    const social = s.social || {};
    [['twitter', 'Twitter / X'], ['tiktok', 'TikTok'], ['twitch', 'Twitch']].forEach(([key, label]) => {
        if (social[key]) items.push({ title: label, sub: String(social[key]).replace(/^https?:\/\/(www\.)?/, ''), url: social[key], icon: 'globe' });
    });
    (social.custom || []).forEach(c => items.push({ title: c.label, sub: String(c.url).replace(/^https?:\/\/(www\.)?/, ''), url: c.url, icon: 'link' }));
    return items.map(cardHtml).join('');
}

function projectsHtml(s) {
    return (s.projects || []).map(p => {
        const href = safeHref(p.url);
        const external = /^https?:/i.test(href) ? ' target="_blank" rel="noopener noreferrer"' : '';
        const inner = `<div class="proj-top"><div class="proj-title">${esc(p.title)}</div>` +
            (href ? `<div class="proj-arr"><svg viewBox="0 0 24 24" aria-hidden="true">${ARROW_UP}</svg></div>` : '') +
            '</div>' +
            (p.desc ? `<div class="proj-desc">${esc(p.desc)}</div>` : '') +
            (p.tags && p.tags.length ? `<div class="proj-tags">${p.tags.map(t => `<div class="proj-tag">${esc(t)}</div>`).join('')}</div>` : '');
        return href
            ? `<a class="proj reveal in" href="${esc(href)}"${external}>${inner}</a>`
            : `<div class="proj reveal in">${inner}</div>`;
    }).join('');
}

function statsHtml(s) {
    const st = s.stats || {};
    if (st.show === false || !(st.items || []).length) return '';
    return st.items.map(i => `<div class="st"><div class="st-n">${esc(i.n)}</div><div class="st-l">${esc(i.l)}</div></div>`).join('');
}

function heroButtonsHtml(s) {
    const parts = [];
    let first = true;
    (s.links || []).forEach(l => {
        const href = safeHref(l.url);
        if (l.enabled === false || !l.hero || !href) return;
        parts.push(`<a class="btn ${first ? 'btn-p' : 'btn-o'}" href="${esc(href)}" target="_blank" rel="noopener noreferrer">${icon(l.icon)}${esc(l.title)}</a>`);
        first = false;
    });
    ((s.hero && s.hero.extraButtons) || []).forEach(b => {
        const href = safeHref(b.url);
        if (!href) return;
        parts.push(`<a class="btn ${b.style === 'primary' ? 'btn-p' : 'btn-o'}" href="${esc(href)}">${esc(b.label)}</a>`);
    });
    return parts.join('');
}

function profileRowsHtml(s) {
    const rows = (s.profile && s.profile.rows) || [];
    return rows.map(r => `<div><dt>${esc(r.label)}</dt><dd>${esc(r.value)}</dd></div>`).join('');
}

function renderPage(html, settings, origin = DEFAULT_ORIGIN) {
    const s = settings || {};
    const seo = s.seo || {};
    const hero = s.hero || {};
    const profile = s.profile || {};
    const footer = s.footer || {};
    const codeWindow = s.codeWindow || {};
    const layout = s.layout || {};
    const name = String(hero.name || 'DoggoJr');

    const title = String(seo.title || '').trim() || 'DoggoJr \u2014 ZumHub';
    const desc = String(seo.description || '').trim().slice(0, 200);
    const image = seo.image ? (seo.image.startsWith('/') ? origin + seo.image : seo.image) : `${origin}/assets/og.jpg`;

    let out = html;
    out = out.replace(/<title>[^<]*<\/title>/, () => `<title>${esc(title)}</title>`);
    out = setMeta(out, 'property', 'og:title', title);
    out = setMeta(out, 'name', 'twitter:title', title);
    if (desc) {
        out = setMeta(out, 'name', 'description', desc);
        out = setMeta(out, 'property', 'og:description', desc);
        out = setMeta(out, 'name', 'twitter:description', desc);
    }
    out = out.split(DEFAULT_ORIGIN + '/assets/og.jpg').join(image);
    out = out.split(DEFAULT_ORIGIN).join(origin);

    out = slot(out, 'name', nameHtml(name));
    out = slot(out, 'nav-name', nameHtml(name));
    out = slot(out, 'tag', esc(hero.tag || 'Roblox Scripter'));
    out = slot(out, 'bio', esc(hero.bio || ''));
    out = slot(out, 'stats', statsHtml(s));
    out = slot(out, 'buttons', heroButtonsHtml(s));
    out = slot(out, 'cards', cardsHtml(s));
    out = slot(out, 'projects', projectsHtml(s));
    out = slot(out, 'idc-tl', esc(profile.topLeft || ''));
    out = slot(out, 'idc-tr', esc(profile.topRight || ''));
    out = slot(out, 'idc-name', esc(name));
    out = slot(out, 'idc-handle', esc(profile.handle || ''));
    out = slot(out, 'idc-mark', esc(profile.mark || ''));
    out = slot(out, 'idc-rows', profileRowsHtml(s));
    out = slot(out, 'win-file', esc(codeWindow.file || 'zumhub.lua'));
    out = slot(out, 'win-name', `"${esc(name)}"`);
    out = slot(out, 'sec-projects', esc((layout.sections || []).find(x => x.id === 'projects')?.title || 'Projects'));
    out = slot(out, 'sec-links', esc((layout.sections || []).find(x => x.id === 'links')?.title || 'Find me'));
    out = slot(out, 'footer-left', esc(footer.left || 'DoggoJr \u2014 ZumHub'));
    out = slot(out, 'footer-right', esc(footer.right || 'built by hand'));
    out = slot(out, 'foot-mark', esc(name.toUpperCase()));

    const hasProjects = !!(s.projects && s.projects.length);
    const hasLinks = !!(cardsHtml(s) || (layout.embed && layout.embed.enabled !== false));
    out = setHidden(out, 'section', 'projects', !hasProjects);
    out = setHidden(out, 'a', 'navlink-projects', !hasProjects);
    out = setHidden(out, 'button', 'cmdk-projects', !hasProjects);
    out = setHidden(out, 'section', 'links', !hasLinks);
    out = setHidden(out, 'div', 'hero-stats', !statsHtml(s));
    out = setHidden(out, 'div', 'hero-btns', !heroButtonsHtml(s));
    out = setHidden(out, 'div', 'win', codeWindow.show === false);
    out = setHidden(out, 'div', 'embed-box', !(layout.embed && layout.embed.enabled !== false));
    out = setHidden(out, 'dl', 'idc-rows', !(profile.rows || []).length);

    const embed = layout.embed || {};
    if (embed.user) {
        const user = encodeURIComponent(embed.user);
        out = out.replace(/(<a[^>]*\bid="embed-link"[^>]*\bhref=")[^"]*(")/, (_, a, b) => `${a}https://rscripts.net/user/${esc(user)}${b}`);
        out = out.replace(/(<img[^>]*\bid="embed-img"[^>]*\bsrc=")[^"]*(")/, (_, a, b) => `${a}https://rscripts.net/api/embed/user/${esc(user)}?theme=dark${b}`);
    }

    // Hand the same settings to the client so hydration starts from server state
    // instead of overwriting it with defaults.
    // The seed must be bare JSON (no comment wrappers) because the client
    // parses its textContent directly.
    out = out.replace(/<!--z:settings-->[\s\S]*?<!--\/z:settings-->/, () => esc(JSON.stringify(s)));
    return versionAssets(out);
}

function fallbackPage() {
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<meta name="color-scheme" content="dark">
<title>ZumHub — reconnecting</title>
<style>
:root{color-scheme:dark}
*{box-sizing:border-box;margin:0}
body{min-height:100vh;display:grid;place-items:center;padding:24px;background:#06060e;color:#b3abd4;font:15px/1.7 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
background-image:radial-gradient(ellipse 80% 60% at 50% -10%,rgba(124,92,191,.28),transparent 70%),repeating-linear-gradient(115deg,rgba(255,255,255,.025) 0 1px,transparent 1px 26px)}
main{max-width:520px;width:100%;padding:32px 30px 30px;border-radius:24px;
background:linear-gradient(160deg,rgba(255,255,255,.1),rgba(255,255,255,.025));border:1px solid rgba(255,255,255,.14);
box-shadow:0 30px 80px rgba(0,0,0,.6),inset 0 1px 0 rgba(255,255,255,.25);backdrop-filter:blur(22px) saturate(170%)}
.code{font-size:11px;letter-spacing:.22em;text-transform:uppercase;color:#8a82a8}
h1{font:800 clamp(2.2rem,8vw,3.2rem)/.95 'Syne',ui-sans-serif,system-ui,sans-serif;letter-spacing:-.045em;color:#f6f2ff;margin:.7rem 0 1rem}
h1 span{color:#c9b0ff}
p{margin-bottom:.8rem}
.small{font-size:12px;color:#8a82a8}
a{display:inline-block;margin-top:1.4rem;padding:.7rem 1.2rem;border-radius:999px;background:linear-gradient(135deg,#7c5cbf,#ff4d9d);color:#fff;text-decoration:none;font-weight:600;letter-spacing:.01em}
a:hover,a:focus-visible{filter:brightness(1.12)}
</style>
</head>
<body>
<main>
<div class="code">503 / off stage</div>
<h1>Back in a<span>.</span></h1>
<p>The page shell could not be rendered right now. Nothing is lost — the site content lives in the vault.</p>
<p class="small">This is a temporary fault, usually a cold start or a settings read. Retry in a moment.</p>
<a href="/home">try again</a>
</main>
</body>
</html>`;
}

function sendFallback(res) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Retry-After', '30');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
    return res.status(503).send(fallbackPage());
}

const internals = { loadTemplate, renderPage, fallbackPage, versionAssets, versionOf, esc, slot };

module.exports = async (req, res) => {
    const shell = internals.loadTemplate();
    if (!shell) {
        console.error('[page] home/index.html shell missing');
        return sendFallback(res);
    }

    let settings;
    try {
        settings = (await readSettings()).settings;
    } catch (e) {
        console.error(`[page] settings read failed: ${e.message}`);
        return sendFallback(res);
    }

    let html;
    try {
        html = internals.renderPage(shell, settings, originOf(req));
    } catch (e) {
        console.error(`[page] render failed: ${e.message}`);
        return sendFallback(res);
    }

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-ZumHub-Render', 'ssr');
    return res.status(200).send(html);
};

module.exports._internals = internals;
