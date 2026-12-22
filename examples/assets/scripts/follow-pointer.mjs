import { Script } from 'playcanvas';

/**
 * @import { CameraComponent } from 'playcanvas';
 */

export class FollowPointer extends Script {
    static scriptName = 'followPointer';

    initialize() {
        const canvas = this.app.graphicsDevice.canvas;

        // The first position, and the first after the pointer enters the canvas or comes down on
        // it, is a jump: the pointer didn't travel there from where the entity is
        let jump = true;
        const onJump = () => {
            jump = true;
        };
        canvas.addEventListener('pointerenter', onJump);
        canvas.addEventListener('pointerdown', onJump);

        canvas.addEventListener('pointermove', (event) => {
            /** @type {CameraComponent} */
            const camera = this.app.root.findComponent('camera');
            const { z } = camera.entity.getPosition();
            const { x, y } = camera.screenToWorld(event.clientX, event.clientY, z);
            if (jump) {
                this._jumpTo(x, y, 0);
                jump = false;
            } else {
                this.entity.setPosition(x, y, 0);
            }
        });
    }

    /**
     * Moves the entity without giving its kinematic body any speed. The physics engine gives a
     * kinematic body the speed it would need to cover its last move in one step, so a jump into
     * other bodies would strike them at hundreds of units a second and fling them far away.
     *
     * @param {number} x - The x-coordinate to move to.
     * @param {number} y - The y-coordinate to move to.
     * @param {number} z - The z-coordinate to move to.
     * @private
     */
    _jumpTo(x, y, z) {
        const rigidbody = this.entity.rigidbody;
        if (!rigidbody?.body) {
            this.entity.setPosition(x, y, z);
            return;
        }

        rigidbody.teleport(x, y, z);

        // The speed comes from the gap between the body's transform and the one it had at the
        // last step. Teleporting clears that gap only for dynamic bodies, so for a kinematic
        // body it is cleared on the Ammo body directly.
        const body = rigidbody.body;
        body.setInterpolationWorldTransform(body.getWorldTransform());
    }
}
