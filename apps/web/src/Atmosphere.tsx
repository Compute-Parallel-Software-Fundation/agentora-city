import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Color, Group, PMREMGenerator } from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { WorldSnapshot } from '../../backend/src/types';
import { houses } from '../../backend/src/district';

function Rain() {
  const group = useRef<Group>(null);
  const drops = useMemo(()=>{
    const points:number[] = [];
    for (let i=0;i<2250;i++) {
      const x = Math.random()*80-40, y = Math.random()*24, z = Math.random()*75-30;
      if (houses.some(h=>Math.abs(x-h.x)<3.3 && z>h.z-3.3 && z<h.z+4.05)) continue;
      points.push(x,y,z,x+.04,y-.42,z);
    }
    return new Float32Array(points);
  },[]);
  useFrame(({clock})=>{
    if (group.current) group.current.position.y = -(clock.elapsedTime*13%24);
  });
  return <group ref={group}>
    {[0,24].map(y=><lineSegments key={y} position={[0,y,0]}>
      <bufferGeometry><bufferAttribute attach="attributes-position" args={[drops,3]}/></bufferGeometry>
      <lineBasicMaterial color="#cde5ff" transparent opacity={.32} depthWrite={false}/>
    </lineSegments>)}
  </group>;
}

export function Atmosphere({weather,timeOfDay}:Pick<WorldSnapshot,'weather'|'timeOfDay'>) {
  const {gl,scene} = useThree();
  useEffect(()=>{
    const generator = new PMREMGenerator(gl);
    const room = new RoomEnvironment();
    const environment = generator.fromScene(room,.04);
    scene.environment = environment.texture;
    room.dispose();
    generator.dispose();
    return ()=>{
      scene.environment = null;
      environment.dispose();
    };
  },[gl,scene]);
  const angle = (timeOfDay-6)*Math.PI/12;
  const elevation = Math.sin(angle);
  const day = Math.min(1,Math.max(0,(elevation+.2)*2.5));
  const dusk = Math.max(0,1-Math.abs(elevation-.12)*2.4);
  const clear = weather==='clear';
  const sky = new Color('#101d39').lerp(new Color(clear?'#bfdef6':'#8497ab'),day)
    .lerp(new Color('#ffa271'),dusk*(clear ? .72 : .28));
  useEffect(()=>{scene.environmentIntensity = .14+day*.3;},[scene,day]);
  return <>
    <color attach="background" args={[sky]}/>
    <fog attach="fog" args={[sky,weather==='rain'?24:54,weather==='rain'?92:132]}/>
    <hemisphereLight args={['#d6eaff','#c8a185',.55+day*.97]}/>
    <directionalLight position={[Math.cos(angle)*35,Math.max(6,elevation*36),15]}
      color={new Color('#fff1dc').lerp(new Color('#ffad68'),dusk)}
      intensity={day*(clear?2.45+dusk:.85)} castShadow={day>.05}
      shadow-camera-left={-52} shadow-camera-right={52} shadow-camera-top={48} shadow-camera-bottom={-48}
      shadow-camera-far={90} shadow-bias={-.0004} shadow-mapSize-width={2048} shadow-mapSize-height={2048}/>
    {weather==='rain' && <Rain/>}
  </>;
}
