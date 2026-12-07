/**
 * Page glue for tropical-noon.html: the panel's switch between the demo, exploring and walking,
 * and its sound switch, which mutes the island's sound (see NoonAudio).
 *
 * The switch sets the view's mode attribute, as the page's own markup does, and is the only way
 * out of the demo. The app fires noon:mode whenever the mode changes, from the switch or from
 * within the view, when a number key goes to a viewpoint, and the panel and the attribute follow
 * it. The walk's hint follows the mouse as well: captured, free, or refused by the browser, as
 * embedded browsers do.
 */
import { whenReady } from '@playcanvas/web-components';

const panel = document.querySelector('.noon-panel');
const view = document.querySelector('pc-script-instance[name="noonView"]');
const buttons = panel.querySelectorAll('.noon-mode');
const audio = document.querySelector('pc-script-instance[name="noonAudio"]');
const soundToggle = document.getElementById('sound-toggle');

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

const { app } = await whenReady('pc-app');
app.on('noon:mode', (mode) => {
    show(mode);
    view.setAttribute('mode', mode);
});
show(view.script?.mode ?? view.getAttribute('mode'));
