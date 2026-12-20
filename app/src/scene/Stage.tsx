import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect } from "react";
import { Fog, PerspectiveCamera } from "three";
import { Daruma } from "./Daruma";
import { Hand } from "./Hand";
import { World } from "./World";
import { useScene } from "./store";

function Rig() {
  const { camera, size, scene } = useThree();
  useEffect(() => {
    // Keep the cast the same width on narrow phones and wide desktops.
    const c = camera as PerspectiveCamera;
    c.fov = size.width < size.height ? 58 : 46;
    c.updateProjectionMatrix();
    scene.fog = new Fog("#132232", 8, 24);
  }, [camera, size, scene]);
  useFrame((_, dt) => {
    const { shot } = useScene.getState();
    const z = shot === "home" ? 7.2 : 6.4, y = shot === "home" ? -0.75 : shot.startsWith("pointer") ? 0.3 : 0;
    const k = 1 - Math.exp(-Math.min(dt, 0.05) * 3);
    camera.position.z += (z - camera.position.z) * k;
    camera.position.y += (y - camera.position.y) * k;
  });
  return null;
}

export default function Stage() {
  return (
    <Canvas className="stage" dpr={[1, 1.75]} camera={{ position: [0, 0.5, 7.2], fov: 50 }} gl={{ alpha: true, antialias: true, powerPreference: "high-performance" }}>
      <hemisphereLight args={["#ffe9c9", "#22405a", 1.5]} />
      <directionalLight position={[3, 5, 6]} intensity={2.3} color="#fff1db" />
      <directionalLight position={[-5, 2, -3]} intensity={2.2} color="#5fb4e8" />
      <Rig />
      <World />
      <Daruma />
      <Hand />
    </Canvas>
  );
}
