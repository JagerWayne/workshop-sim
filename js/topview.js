// A top-down "screen": a second pass of the same scene into a corner of the canvas, following the tool.
import * as THREE from 'three';
import { renderer, scene, view } from './scene.js';

const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 10); // sees layer 0 only, so the lamp never blocks it
camera.up.set(0, 0, -1); // chuck on the left, operator side at the bottom

export function createTopView(screen) {
  let half = 2.2; // half of the visible height in cm
  screen.onclick = () => screen.classList.toggle('big');
  return {
    zoom() { half = half > 1.5 ? 1.1 : 2.2; return half; },
    // x, z: world point to keep in the middle
    render(x, z) {
      if (screen.hidden) return;
      const box = screen.getBoundingClientRect(), area = view.getBoundingClientRect();
      if (!box.width || !area.height) return;
      const left = box.left - area.left, bottom = area.bottom - box.bottom;
      const wide = half * box.width / box.height;
      Object.assign(camera, { left: -wide, right: wide, top: half, bottom: -half });
      camera.updateProjectionMatrix();
      camera.position.set(x, 6, z);
      camera.lookAt(x, 0, z);
      renderer.setScissorTest(true);
      renderer.setScissor(left, bottom, box.width, box.height);
      renderer.setViewport(left, bottom, box.width, box.height);
      renderer.shadowMap.autoUpdate = false; // shadows were already drawn by the main pass
      renderer.render(scene, camera);
      renderer.shadowMap.autoUpdate = true;
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, view.clientWidth, view.clientHeight);
    },
  };
}
