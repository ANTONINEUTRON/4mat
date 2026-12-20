// A webcam stand-in: MediaPipe's generic face mesh, painted with simple features, that can turn its head.
// window.fakeFace = { yaw, pitch } in degrees, from the sitter's point of view (+yaw = their left, +pitch = up).
import * as THREE from "three";
import obj from "./canonical_face_model.obj?raw";

const LOOPS = {
  "#fff": [[33,7,163,144,145,153,154,155,133,173,157,158,159,160,161,246],[263,249,390,373,374,380,381,382,362,398,384,385,386,387,388,466]],
  "#3a2418": [[70,63,105,66,107,55,65,52,53,46],[300,293,334,296,336,285,295,282,283,276]],
  "#a8443f": [[61,146,91,181,84,17,314,405,321,375,291,409,270,269,267,0,37,39,40,185]],
};
export function stream() {
  const v = [], vt = [], pos = [], uv = [], uvOf = [];
  for (const line of obj.split("\n")) {
    const [k, ...a] = line.trim().split(/\s+/);
    if (k === "v") v.push(a.map(Number));
    if (k === "vt") vt.push(a.map(Number));
    if (k === "f") for (const c of a) { const [i, j] = c.split("/").map((n) => n - 1); pos.push(...v[i]); uv.push(...vt[j]); uvOf[i] = vt[j]; }
  }
  const S = 1024, t = Object.assign(document.createElement("canvas"), { width: S, height: S }), x = t.getContext("2d");
  x.fillStyle = "#d9a586"; x.fillRect(0, 0, S, S);
  const at = (i) => [uvOf[i][0] * S, (1 - uvOf[i][1]) * S];
  for (const [color, loops] of Object.entries(LOOPS)) for (const l of loops) {
    x.fillStyle = color; x.beginPath(); l.forEach((i) => x.lineTo(...at(i))); x.fill();
    if (color === "#fff") { const p = l.map(at), cx = p.reduce((s, q) => s + q[0], 0) / p.length, cy = p.reduce((s, q) => s + q[1], 0) / p.length; x.fillStyle = "#2b1a10"; x.beginPath(); x.arc(cx, cy, 13, 0, 7); x.fill(); }
  }
  x.fillStyle = "#7d4a3a"; for (const i of [97, 326]) { const [a, b] = at(i); x.beginPath(); x.arc(a, b, 7, 0, 7); x.fill(); }
  const tex = new THREE.CanvasTexture(t); tex.colorSpace = THREE.SRGBColorSpace;
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); g.computeVertexNormals();
  const head = new THREE.Group();
  head.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8, side: THREE.DoubleSide })));
  const skull = new THREE.Mesh(new THREE.SphereGeometry(8.6, 40, 30), new THREE.MeshStandardMaterial({ color: "#33221a" })); skull.position.set(0, 2.5, -5.5); skull.scale.set(0.95, 1.12, 1); head.add(skull);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 5, 14), new THREE.MeshStandardMaterial({ color: "#c99678" })); neck.position.set(0, -13, -5);
  const scene = new THREE.Scene(); scene.background = new THREE.Color("#8fa3ad");
  scene.add(head, neck, new THREE.HemisphereLight("#fff", "#998", 2)); const sun = new THREE.DirectionalLight("#fff", 1.6); sun.position.set(4, 8, 12); scene.add(sun);
  const cam = new THREE.PerspectiveCamera(45, 4 / 3, 1, 200); cam.position.z = 42;
  const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); r.setSize(640, 480, false);
  window.fakeFace = { yaw: 0, pitch: 0 }; let yaw = 0, pitch = 0;
  setInterval(() => {
    yaw += (window.fakeFace.yaw - yaw) * 0.35; pitch += (window.fakeFace.pitch - pitch) * 0.35;
    head.rotation.set(-pitch * Math.PI / 180, yaw * Math.PI / 180, 0); r.render(scene, cam);
  }, 40);
  return r.domElement.captureStream(25);
}
