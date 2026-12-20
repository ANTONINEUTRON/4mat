import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import { Group, LatheGeometry, MathUtils, Vector2 } from "three";
import { useScene } from "./store";

const YAW = [0, 0.95, 0, -0.95], PITCH = [-0.62, 0, 0.55, 0];

/** The system player: a daruma, the doll that always rights itself. */
export function Daruma() {
  const ref = useRef<Group>(null!);
  const body = useMemo(() => {
    const pts = Array.from({ length: 33 }, (_, i) => {
      const a = -Math.PI / 2 + (i / 32) * Math.PI;
      return new Vector2(Math.max(0.0001, Math.cos(a) * (1.3 - 0.1 * Math.sin(a))), Math.sin(a) * 1.22);
    });
    return new LatheGeometry(pts, 56);
  }, []);

  useFrame(({ clock }, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05), t = clock.elapsedTime;
    const { shot, head } = useScene.getState();
    const g = ref.current;
    g.visible = shot === "home" || shot === "pointer";
    const k = 1 - Math.exp(-dt * (head !== null ? 17 : 5));
    g.rotation.y = MathUtils.lerp(g.rotation.y, head !== null ? YAW[head] : Math.sin(t * 0.7) * 0.07, k);
    g.rotation.x = MathUtils.lerp(g.rotation.x, head !== null ? PITCH[head] : 0, k);
    g.rotation.z = MathUtils.lerp(g.rotation.z, head === null ? Math.sin(t * 1.1) * 0.045 : 0, k);
    g.position.y = (shot === "home" ? 0.15 : 0.45) + Math.sin(t * 1.1) * 0.03;
  });

  const ink = <meshStandardMaterial color="#171210" roughness={0.7} />;
  const gold = <meshStandardMaterial color="#f2b632" roughness={0.35} metalness={0.45} />;
  return (
    <group ref={ref} position={[0, 0.45, -0.6]}>
      <mesh geometry={body}><meshStandardMaterial color="#e03a22" roughness={0.32} /></mesh>
      <mesh position={[0, 0.2, 0.56]} scale={[0.84, 0.62, 0.8]}><sphereGeometry args={[1, 40, 28]} /><meshStandardMaterial color="#f9e9cc" roughness={0.6} /></mesh>
      {[-1, 1].map((s) => (
        <group key={s} scale={[s, 1, 1]}>
          <mesh position={[0.31, 0.27, 1.2]} rotation={[0, 0.25, 0]} scale={[1, 1, 0.45]}><sphereGeometry args={[0.235, 28, 20]} /><meshStandardMaterial color="#ffffff" roughness={0.25} /></mesh>
          <mesh position={[0.3, 0.26, 1.3]} scale={[1, 1, 0.4]}><sphereGeometry args={[0.105, 20, 16]} />{ink}</mesh>
          <mesh position={[0.34, 0.6, 1.12]} rotation={[-0.35, 0.25, 0.28]} scale={[1, 0.42, 0.5]}><capsuleGeometry args={[0.15, 0.3, 6, 14]} />{ink}</mesh>
          <mesh position={[0.34, 0.6, 1.12]} rotation={[-0.35, 0.25, Math.PI / 2 + 0.28]} scale={[0.6, 1, 0.5]}><capsuleGeometry args={[0.14, 0.34, 6, 14]} />{ink}</mesh>
          <mesh position={[0.25, -0.1, 1.3]} rotation={[0, 0.2, 1.25]} scale={[0.55, 1, 0.5]}><capsuleGeometry args={[0.1, 0.28, 6, 14]} />{ink}</mesh>
          <mesh position={[0.74, -0.5, 0.98]} rotation={[0.2, 0.7, 0.5]}><torusGeometry args={[0.24, 0.035, 10, 32, 4.2]} />{gold}</mesh>
        </group>
      ))}
      <mesh position={[0, 0.06, 1.36]}><sphereGeometry args={[0.085, 18, 14]} /><meshStandardMaterial color="#f0c9a0" roughness={0.5} /></mesh>
      <mesh position={[0, -0.2, 1.29]} rotation={[0, 0, Math.PI / 2]} scale={[0.5, 1, 0.4]}><capsuleGeometry args={[0.05, 0.2, 6, 12]} /><meshStandardMaterial color="#a92a18" /></mesh>
      <mesh position={[0, -0.74, 1.1]} rotation={[0.35, 0, Math.PI / 4]}><boxGeometry args={[0.2, 0.2, 0.05]} />{gold}</mesh>
    </group>
  );
}
