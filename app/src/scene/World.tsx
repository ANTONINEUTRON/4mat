import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import { AdditiveBlending, BufferAttribute, CanvasTexture, Group, Points } from "three";
import { useScene } from "./store";

function Gate({ position, rotation = 0, scale = 1 }: { position: [number, number, number]; rotation?: number; scale?: number }) {
  const red = <meshStandardMaterial color="#c9341f" roughness={0.6} />;
  return (
    <group position={position} rotation={[0, rotation, 0]} scale={scale}>
      {[-1, 1].map((s) => (
        <group key={s}>
          <mesh position={[s * 1.5, 0, 0]} rotation={[0, 0, s * 0.05]}><cylinderGeometry args={[0.15, 0.19, 4.2, 16]} />{red}</mesh>
          <mesh position={[s * 1.6, -2, 0]}><cylinderGeometry args={[0.26, 0.28, 0.4, 16]} /><meshStandardMaterial color="#15100e" /></mesh>
        </group>
      ))}
      <mesh position={[0, 1.35, 0]}><boxGeometry args={[3.7, 0.22, 0.2]} />{red}</mesh>
      <mesh position={[0, 2.1, 0]}><boxGeometry args={[4.5, 0.26, 0.36]} />{red}</mesh>
      <mesh position={[0, 2.3, 0]}><boxGeometry args={[4.9, 0.14, 0.46]} /><meshStandardMaterial color="#15100e" /></mesh>
    </group>
  );
}

function Embers() {
  const ref = useRef<Points>(null!);
  const N = 90;
  const pos = useMemo(() => Float32Array.from({ length: N * 3 }, (_, i) => (Math.random() - 0.5) * [11, 9, 8][i % 3]), []);
  const glow = useMemo(() => {
    const c = Object.assign(document.createElement("canvas"), { width: 32, height: 32 }), x = c.getContext("2d")!;
    const g = x.createRadialGradient(16, 16, 0, 16, 16, 16);
    g.addColorStop(0, "#fff");
    g.addColorStop(1, "#fff0");
    x.fillStyle = g;
    x.fillRect(0, 0, 32, 32);
    return new CanvasTexture(c);
  }, []);
  useFrame(({ clock }, dt) => {
    const a = ref.current.geometry.attributes.position as BufferAttribute;
    for (let i = 0; i < N; i++) {
      const y = a.getY(i) + Math.min(dt, 0.05) * (0.18 + (i % 7) * 0.05);
      a.setY(i, y > 4.5 ? -4.5 : y);
      a.setX(i, a.getX(i) + Math.sin(clock.elapsedTime + i) * 0.0016);
    }
    a.needsUpdate = true;
  });
  return (
    <points ref={ref}>
      <bufferGeometry><bufferAttribute attach="attributes-position" args={[pos, 3]} /></bufferGeometry>
      <pointsMaterial map={glow} size={0.11} color="#ffb765" transparent opacity={0.8} blending={AdditiveBlending} depthWrite={false} />
    </points>
  );
}

/** Night shrine: a moon, a lane of gates receding into mist, and a stone stage. */
export function World() {
  const ref = useRef<Group>(null!);
  useFrame(({ pointer }, dt) => {
    ref.current.visible = !useScene.getState().shot.includes("camera");
    ref.current.rotation.y += (pointer.x * 0.04 - ref.current.rotation.y) * Math.min(1, dt * 3);
  });
  return (
    <>
      <Embers />
      <group ref={ref}>
        <mesh position={[0, 2.4, -17]}><circleGeometry args={[5.4, 64]} /><meshBasicMaterial color="#f7d9a3" fog={false} /></mesh>
        {[0, 1, 2, 3].map((i) => <Gate key={i} position={[0, 0.75 + i * 0.16, -3.4 - i * 3]} scale={1.15} />)}
        <mesh position={[0, -1.55, -1]}><cylinderGeometry args={[3, 3.3, 0.5, 64]} /><meshStandardMaterial color="#26394a" roughness={0.9} /></mesh>
        <mesh position={[0, -1.29, -1]} rotation={[-Math.PI / 2, 0, 0]}><ringGeometry args={[2.35, 2.45, 64]} /><meshBasicMaterial color="#f2b632" /></mesh>
        <mesh position={[0, -1.85, -10]} rotation={[-Math.PI / 2, 0, 0]}><planeGeometry args={[60, 40]} /><meshStandardMaterial color="#142433" roughness={1} /></mesh>
      </group>
    </>
  );
}
