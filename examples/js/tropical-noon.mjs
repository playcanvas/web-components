/**
 * Page glue for tropical-noon.html: the panel's switch between the demo and exploring, its sound
 * switch, which mutes the island's sound (see NoonAudio), and the buttons that take the boat out
 * from the jetty, and bring it back.
 *
 * The switch sets the view's mode attribute, as the page's own markup does, and is the only way
 * out of the demo. The app fires noon:mode whenever the mode changes, and the panel and the
 * attribute follow it. The walk's hint follows the mouse as well: captured, free, or refused by
 * the browser, as embedded browsers do, and as iOS Safari always does, having no pointer lock. And
 * the page follows the boat, as the app fires noon:boat: near the moored boat, a button comes up
 * that takes it out, and aboard, one that brings it back, each setting or clearing the view's
 * aboard attribute as the E key does; and aboard, the hint is the boat's. On a touch screen, where
 * the hints are for touch, the joystick that walks, or steers the boat, is drawn under the thumb.
 */
import { whenReady } from '@playcanvas/web-components';

const panel = document.querySelector('.noon-panel');
const view = document.querySelector('pc-script-instance[name="noonView"]');
const buttons = panel.querySelectorAll('.noon-mode');
const actions = document.querySelectorAll('.noon-action');
const audio = document.querySelector('pc-script-instance[name="noonAudio"]');
const soundToggle = document.getElementById('sound-toggle');
const joystick = document.querySelector('.noon-joystick');
const stick = joystick.querySelector('.noon-stick');

/**
 * Shows a mode as the one in force: its button pressed and its hint.
 *
 * @param {string} mode - The mode.
 */
const show = (mode) => {
    panel.dataset.mode = mode;
    for (const button of buttons) {
        button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
    }
};

for (const button of buttons) {
    button.addEventListener('click', () => view.setAttribute('mode', button.dataset.mode));
}

// The boat's buttons: one near the moored boat, which takes it out, and one aboard, which brings
// it back. Each lets go of the focus once pressed, or Space, which jumps, would press it again.
for (const button of actions) {
    button.addEventListener('click', () => {
        view.setAttribute('aboard', String(button.dataset.boat === 'near'));
        button.blur();
    });
}

// How far up the view the panel reaches, above which the boat's buttons ride where they would
// run into it (see tropical-noon.html): its height, and its gap from the bottom when it is not
// docked along it.
new ResizeObserver(() => {
    const reach = panel.offsetHeight + parseFloat(getComputedStyle(panel).bottom);
    document.body.style.setProperty('--noon-panel-reach', `${Math.round(reach)}px`);
}).observe(panel);

soundToggle.addEventListener('click', () => {
    const on = soundToggle.getAttribute('aria-pressed') !== 'true';
    soundToggle.setAttribute('aria-pressed', String(on));
    audio.setAttribute('muted', String(!on));
});

document.addEventListener('pointerlockchange', () => {
    panel.dataset.mouse = document.pointerLockElement ? 'captured' : 'free';
});
document.addEventListener('pointerlockerror', () => {
    panel.dataset.mouse = 'refused';
});
if (!('requestPointerLock' in Element.prototype)) {
    panel.dataset.mouse = 'refused';
}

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
app.on('noon:mode', (mode) => {
    show(mode);
    view.setAttribute('mode', mode);
    // (a walk ended with the thumb still down leaves no joystick behind)
    joystick.hidden = true;
});
app.on('noon:boat', (boat) => {
    panel.dataset.boat = boat;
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
