// Saves the machined bar (not the lathe) as GLB (metres) or OBJ (millimetres, long axis along Z).
import * as THREE from 'three';

export async function partFile(geometry, format) {
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: 0xcfd6de, metalness: .35, roughness: .5 }));
  mesh.name = 'part';
  if (format === 'glb') {
    const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
    geometry.scale(.01, .01, .01); // 1 unit is 1 cm
    return new Blob([await new GLTFExporter().parseAsync(mesh, { binary: true })], { type: 'model/gltf-binary' });
  }
  const { OBJExporter } = await import('three/addons/exporters/OBJExporter.js');
  geometry.scale(10, 10, 10).rotateX(Math.PI / 2);
  return new Blob([new OBJExporter().parse(mesh)], { type: 'text/plain' });
}

export function download(blob, name) {
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}
