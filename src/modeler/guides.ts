import { Box3, Box3Helper, Camera, Mesh, Scene, Vector3 } from "three";

export function dimensionOverlay(canvas: HTMLCanvasElement, scene: Scene) {
  const box = new Box3(),
    guide = new Box3Helper(box, 0x58d9ed);
  Object.assign(guide.material, { depthTest: false, depthWrite: false, transparent: true });
  guide.renderOrder = 9;
  guide.visible = false;
  scene.add(guide);
  const labels = ["X", "Y", "Z"].map((axis) => {
    const label = document.createElement("span");
    label.className = "dimension";
    label.hidden = true;
    canvas.parentElement?.appendChild(label);
    return { axis, label };
  });
  return {
    update(mesh: Mesh | undefined, camera: Camera, unit: number) {
      guide.visible = false;
      for (const { label } of labels) label.hidden = true;
      if (!mesh?.visible || !mesh.geometry.attributes.position) return;
      box.setFromObject(mesh, true);
      if (box.isEmpty()) return;
      guide.visible = true;
      camera.updateMatrixWorld();
      const center = box.getCenter(new Vector3()),
        size = box.getSize(new Vector3());
      const suffix = unit === 1 ? "m" : unit === 100 ? "cm" : unit === 1000 ? "mm" : "in";
      labels.forEach(({ label, axis }, i) => {
        const p = box.min.clone().setComponent(i, center.getComponent(i)).project(camera);
        const q = box.max.clone().setComponent(i, center.getComponent(i)).project(camera);
        const preferred = i === 1 ? q : p;
        if (
          Math.abs(preferred.z) > 1 ||
          Math.abs(preferred.x) > 0.93 ||
          Math.abs(preferred.y) > 0.91 ||
          size.getComponent(i) < 1e-8
        )
          return;
        const v = box.min.clone().setComponent(i, box.max.getComponent(i)).project(camera);
        if (v.distanceTo(box.min.clone().project(camera)) < 0.025) return;
        label.textContent = axis + " " + Number((size.getComponent(i) * unit).toFixed(4)) + " " + suffix;
        label.style.left = (preferred.x + 1) * 50 + "%";
        label.style.top = (1 - preferred.y) * 50 + "%";
        label.hidden = false;
      });
    },
    dispose() {
      guide.dispose();
      guide.removeFromParent();
      for (const { label } of labels) label.remove();
    },
  };
}
