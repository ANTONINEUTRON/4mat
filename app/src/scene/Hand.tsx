import { useFrame, useThree } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import { Group, Quaternion, Vector3 } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { useScene } from "./store";

const TARGET = [new Vector3(0, 1, 0.12), new Vector3(1, 0, 0.12), new Vector3(0, -1, 0.12), new Vector3(-1, 0, 0.12)].map((v) => v.normalize());
const TURN_ROUND = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI);
const Z = new Vector3(0, 0, 1), AWAY = new Vector3(0, 0, -1);

/** A pointing glove. Built along +Z: index finger forward, fist behind it. */
export function Hand() {
  const ref = useRef<Group>(null!);
  const palm = useMemo(() => new RoundedBoxGeometry(0.78, 1.12, 1.0, 5, 0.26), []);
  const narrow = useThree((s) => s.viewport.aspect < 0.8);
  const v = useMemo(() => ({ q: new Quaternion(), u: new Quaternion(), aim: new Vector3(), pos: new Vector3(), since: 9, last: null as number | null, behind: false }), []);

  useFrame(({ clock }, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05), t = clock.elapsedTime;
    const { shot, hand } = useScene.getState();
    const fromBehind = shot.startsWith("pointer") || shot === "home";
    const g = ref.current;
    g.visible = shot !== "calm" && shot !== "camera-only";
    if (hand !== v.last) { v.last = hand; v.since = 0; }
    v.since += dt;

    // Resting pose sways a little, so it reads as a person holding still.
    v.aim.set(Math.sin(t * 1.3) * 0.06 + (fromBehind ? 0.12 : 0.16), Math.sin(t * 0.9) * 0.05 + (fromBehind ? 0.34 : 0.1), fromBehind ? -1 : 1).normalize();
    if (hand !== null) v.aim.copy(TARGET[hand]);
    v.u.setFromUnitVectors(fromBehind ? AWAY : Z, v.aim);
    v.q.copy(v.u);
    if (fromBehind) v.q.multiply(TURN_ROUND);
    if (fromBehind !== v.behind) { g.quaternion.copy(v.q); v.behind = fromBehind; } // cut, don't spin round
    g.quaternion.slerp(v.q, 1 - Math.exp(-dt * (hand !== null ? 20 : 7)));

    if (shot === "home") v.pos.set(narrow ? 0.45 : 1.2, -1.45, 1.6);
    else if (fromBehind) v.pos.set(0.1, -1.35, 2.0);
    else v.pos.set(0, 0, 1.4);
    if (hand !== null) v.pos.addScaledVector(TARGET[hand], fromBehind ? 0.25 : 0.1);
    g.position.lerp(v.pos, 1 - Math.exp(-dt * 9));
    const punch = v.since < 0.3 && hand !== null ? Math.sin((v.since / 0.3) * Math.PI) * 0.22 : 0;
    g.scale.setScalar((fromBehind ? 0.62 : 0.72) * (1 + punch));
  });

  const glove = <meshStandardMaterial color="#fbf1dc" roughness={0.6} />;
  return (
    <group ref={ref}>
      <mesh geometry={palm}>{glove}</mesh>
      <mesh position={[0, 0.33, 0.98]} rotation={[Math.PI / 2, 0, 0]}><capsuleGeometry args={[0.2, 1.15, 8, 20]} />{glove}</mesh>
      {[0.02, -0.25, -0.48].map((y, i) => (
        <mesh key={y} position={[0.02, y, 0.52 - i * 0.05]} rotation={[0, 0, Math.PI / 2]}><capsuleGeometry args={[0.165 - i * 0.012, 0.44 - i * 0.04, 8, 16]} />{glove}</mesh>
      ))}
      <mesh position={[-0.42, 0.24, 0.3]} rotation={[Math.PI / 2 - 0.15, 0, 0.25]}><capsuleGeometry args={[0.16, 0.55, 8, 16]} />{glove}</mesh>
      <mesh position={[0, 0, -0.62]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.52, 0.62, 0.42, 32]} /><meshStandardMaterial color="#e8412a" roughness={0.5} /></mesh>
      <mesh position={[0, 0, -0.42]} rotation={[0, 0, 0]}><torusGeometry args={[0.5, 0.055, 12, 40]} /><meshStandardMaterial color="#f2b632" roughness={0.35} metalness={0.4} /></mesh>
    </group>
  );
}
