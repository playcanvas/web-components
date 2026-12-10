/**
 * Page glue for tropical-asmr.html: the demo's splash, whose Start button leaves the demo to
 * explore the island, the hints for how to walk or sail, the sound's switch, which mutes the
 * island's sound (see NoonAudio), and the buttons that take the boat out from the jetty, and bring
 * it back.
 *
 * The demo plays as the page opens, under the splash, whose Start button shows once the island is
 * drawn. Start sets the view's mode attribute to explore, for good: it is the only way out of the
 * demo, and there is none back. The app fires noon:mode whenever the mode changes, and the splash,
 * the hints and the attribute follow it: the splash fades away, and the walk's hint shows. That
 * hint follows the mouse as well: captured, free, or refused by the browser, as embedded browsers
 * do, and as iOS Safari always does, having no pointer lock. And the page follows the boat, as the
 * app fires noon:boat: near the moored boat, a button comes up that takes it out, and aboard, one
 * that brings it back, each setting or clearing the view's aboard attribute as the E key does; and
 * aboard, the hint is the boat's. On a touch screen, where the hints are for touch, the joystick
 * that walks, or steers the boat, is drawn under the thumb.
 */
import { whenReady } from '@playcanvas/web-components';

const splash = document.querySelector('.noon-splash');
const start = splash.querySelector('.noon-start');
const hints = document.querySelector('.noon-hints');
const view = document.querySelector('pc-script-instance[name="noonView"]');
const actions = document.querySelectorAll('.noon-action');
const audio = document.querySelector('pc-script-instance[name="noonAudio"]');
const soundToggle = document.getElementById('sound-toggle');
const joystick = document.querySelector('.noon-joystick');
const stick = joystick.querySelector('.noon-stick');

// Start, and the boat's buttons, one near the moored boat, which takes it out, and one aboard,
// which brings it back. Each lets go of the focus once pressed, or Space, which jumps, would press
// it again.
start.addEventListener('click', () => {
    view.setAttribute('mode', 'explore');
    start.blur();
});
for (const button of actions) {
    button.addEventListener('click', () => {
        view.setAttribute('aboard', String(button.dataset.boat === 'near'));
        button.blur();
    });
}

// How far up the view the hints reach, above which the boat's buttons ride where they would run
// into them (see tropical-asmr.html)
new ResizeObserver(() => {
    const reach = hints.offsetHeight + parseFloat(getComputedStyle(hints).bottom);
    document.body.style.setProperty('--noon-hints-reach', `${Math.round(reach)}px`);
}).observe(hints);

soundToggle.addEventListener('click', () => {
    const on = soundToggle.getAttribute('aria-pressed') !== 'true';
    soundToggle.setAttribute('aria-pressed', String(on));
    audio.setAttribute('muted', String(!on));
});

document.addEventListener('pointerlockchange', () => {
    hints.dataset.mouse = document.pointerLockElement ? 'captured' : 'free';
});
document.addEventListener('pointerlockerror', () => {
    hints.dataset.mouse = 'refused';
});
if (!('requestPointerLock' in Element.prototype)) {
    hints.dataset.mouse = 'refused';
}

/**
 * Shows the page for a mode: the splash in the demo, and while exploring, the hints.
 *
 * @param {string} mode - The mode.
 */
const show = (mode) => {
    splash.dataset.mode = mode;
    hints.dataset.mode = mode;
};

/**
 * Draws the joystick, as the first person controller or the boat's helm reports it: where the
 * thumb came down on the left of the view, and where it is now; or hides it once the thumb lifts
 * (all -1).
 *
 * @param {number} bx - Where the thumb came down, across the view in CSS pixels.
 * @param {number} by - Where the thumb came down, down the view.
 * @param {number} sx - Where the stick is, across the view.
 * @param {number} sy - Where the stick is, down the view.
 */
const drawJoystick = (bx, by, sx, sy) => {
    joystick.hidden = bx < 0;
    joystick.style.transform = `translate(${bx}px, ${by}px)`;
    stick.style.transform = `translate(${sx - bx}px, ${sy - by}px)`;
};

const { app } = await whenReady('pc-app');
// The app is ready with the demo started, before its first frame: the way in shows once that
// frame is drawn
app.once('frameend', () => {
    splash.dataset.ready = '';
});
app.on('noon:mode', (mode) => {
    show(mode);
    view.setAttribute('mode', mode);
    // (a walk ended with the thumb still down leaves no joystick behind)
    joystick.hidden = true;
});
app.on('noon:boat', (boat) => {
    hints.dataset.boat = boat;
    view.setAttribute('aboard', String(boat === 'aboard'));
    for (const button of actions) {
        button.hidden = button.dataset.boat !== boat;
    }
    // (nor does one that took the boat out)
    if (boat === 'aboard') {
        joystick.hidden = true;
    }
});
app.on('joystick:left', drawJoystick);
show(view.script?.mode ?? view.getAttribute('mode'));
