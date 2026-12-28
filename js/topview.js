// A top-down "screen": a second pass of the same scene into a corner of the canvas, following the tool.
// On the HDR path it renders into its own half-float target and goes through the pipeline's composite,
// so its tone curve matches the main view. The direct path (Low, ?test) draws straight to the canvas.
import * as THREE from 'three';
import { renderer, scene, view } from './scene.js';

const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 10); // sees layer 0 only, so the lamp never blocks it
camera.up.set(0, 0, -1); // chuck on the left, operator side at the bottom

export function createTopView(screen, { pipeline, settings }) {
  let half = 1.1; // half of the visible height in cm: 2.2 cm around the tool tip by default (2x the old view)
  let target = null;
  screen.onclick = () => screen.classList.toggle('big');
  return {
    zoom() { half = half < 1.5 ? 2.2 : 1.1; return half; },
    // x, z: world point to keep in the middle. heated: the main view shows the heatmap (no tone curve)
    render(x, z, heated = false) {
      if (screen.hidden) return;
      const box = screen.getBoundingClientRect(), area = view.getBoundingClientRect();
      if (!box.width || !area.height) return;
      const left = box.left - area.left, bottom = area.bottom - box.bottom;
      const wide = half * box.width / box.height;
      Object.assign(camera, { left: -wide, right: wide, top: half, bottom: -half });
      camera.updateProjectionMatrix();
      camera.position.set(x, 6, z);
      camera.lookAt(x, 0, z);
      if (!settings.hdr) { // direct path: draw into the corner of the canvas
        renderer.setScissorTest(true);
        renderer.setScissor(left, bottom, box.width, box.height);
        renderer.setViewport(left, bottom, box.width, box.height);
        renderer.render(scene, camera); // shadows: the pipeline draws the shadow map once per frame
        renderer.setScissorTest(false);
        renderer.setViewport(0, 0, view.clientWidth, view.clientHeight);
        return;
      }
      // HDR path: render into a target the size of the corner, then composite with the main tone curve
      const pr = renderer.getPixelRatio();
      if (!target) target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
      target.setSize(Math.max(1, Math.ceil(box.width * pr)), Math.max(1, Math.ceil(box.height * pr)));
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      pipeline.composite(target.texture, { origin: [left, bottom], size: [box.width, box.height], heated });
    },
    dispose() { target?.dispose(); },
  };
}
