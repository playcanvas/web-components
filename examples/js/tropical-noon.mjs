/**
 * Page glue for tropical-noon.html: the panel's switch between the demo, exploring and walking,
 * and its sound switch, which mutes the island's sound (see NoonAudio).
 *
 * The switch sets the view's mode attribute, as the page's own markup does, and is the only way
 * out of the demo. The app fires noon:mode whenever the mode changes, from the switch or from
 * within the view, when a number key goes to a viewpoint, and the panel and the attribute follow
 * it. The walk's hint follows the mouse as well: captured, free, or refused by the browser, as
 * embedded browsers do, and as iOS Safari always does, having no pointer lock. On a touch screen,
 * where the hints are for touch, the walk's joystick is drawn under the thumb.
 */
import { whenReady } from '@playcanvas/web-components';

const panel = document.querySelector('.noon-panel');
const view = document.querySelector('pc-script-instance[name="noonView"]');
const buttons = panel.querySelectorAll('.noon-mode');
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
 * Draws the walk's joystick, as the first person controller reports it: where the thumb came down
 * on the left of the view, and where it is now; or hides it once the thumb lifts (all -1).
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
app.on('joystick:left', drawJoystick);
show(view.script?.mode ?? view.getAttribute('mode'));
