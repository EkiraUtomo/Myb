/* Scroll driver for the oversize ASCII planets and the ZH mark. */
(function () {
    'use strict';
    var sec = document.querySelector('.cosmos');
    if (!sec) return;
    var reduced = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    var label = document.getElementById('cosmos-scene');
    var ticking = false;
    var scenes = [
        { at: 0.74, text: '04 \u2014 the mark' },
        { at: 0.50, text: '03 \u2014 jupiter' },
        { at: 0.24, text: '02 \u2014 mars' },
        { at: -1, text: '01 \u2014 saturn' }
    ];
    var lastScene = '';

    function paint() {
        ticking = false;
        var r = sec.getBoundingClientRect();
        var span = r.height - window.innerHeight;
        var p = span > 0 ? -r.top / span : 0;
        p = Math.max(0, Math.min(1, p));
        p = reduced ? 0 : p;
        sec.style.setProperty('--p', p.toFixed(3));
        if (!label) return;
        for (var i = 0; i < scenes.length; i++) {
            if (p >= scenes[i].at) {
                if (scenes[i].text !== lastScene) {
                    lastScene = scenes[i].text;
                    label.textContent = lastScene;
                }
                break;
            }
        }
    }

    function schedule() {
        if (!ticking) { ticking = true; requestAnimationFrame(paint); }
    }

    addEventListener('scroll', schedule, { passive: true });
    addEventListener('resize', paint);
    paint();

    var arts = document.querySelectorAll('.cosmos-planet');
    Array.prototype.forEach.call(arts, function (pre) {
        var name = pre.getAttribute('data-scene');
        if (!name) return;
        fetch('/assets/ascii/' + name + '.txt').then(function (res) {
            return res.ok ? res.text() : '';
        }).then(function (txt) {
            if (txt) pre.textContent = txt.replace(/\s+$/, '');
        }).catch(function () {});
    });
})();
