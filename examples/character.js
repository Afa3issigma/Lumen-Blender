// Open a copy of Devin2. Adapt these part names and joints to your character.
const rig = lumen.armature("Character Rig");
const parts = [];
function add(name, parent, head, tail, mesh) {
  const joint = lumen.bone(rig, name, { parent, head, tail });
  if (mesh) parts.push([lumen.object(mesh), joint]);
  return joint;
}
const hips = add("Pelvis", null, [0, 0.957, 0], [0, 1.075, 0], "Suit");
const spine = add("Spine", hips, [0, 1.075, 0], [0, 1.408, 0]);
const neck = add("Neck", spine, [0, 1.408, 0], [0, 1.55, 0]);
add("Head", neck, [0, 1.55, 0], [0, 1.82, 0], "Devin");
for (const side of ["L", "R"]) {
  const s = side === "L" ? 1 : -1;
  const knee = [s * 0.098, 0.52, 0.04],
    ankle = [s * 0.123, 0.09, 0],
    elbow = [s * 0.252, 1.115, -0.01];
  const thigh = add("Thigh" + side, hips, [s * 0.098, 0.957, 0], knee, "Cargo" + side);
  const calf = add("Calf" + side, thigh, knee, ankle, "Shin" + side);
  add("Foot" + side, calf, ankle, [s * 0.123, 0.06, 0.15], "Boot" + side);
  const arm = add("Arm" + side, spine, [s * 0.198, 1.408, 0.016], elbow, "Sleeve" + side);
  add("Forearm" + side, arm, elbow, [s * 0.29, 0.87, 0], "Cuff" + side);
}
lumen.bind(rig, parts);
lumen.convertMotion(rig, parts, { restClip: "Lookout", restFrame: 1 });
lumen.clips(rig, "preview", "Walk", { play: true, loop: true });
