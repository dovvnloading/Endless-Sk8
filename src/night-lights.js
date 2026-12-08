import { carYaw } from './collision.js';
import * as THREE from 'three';
import { groundHeight, ROAD_ANGLE, ROAD_SURFACE_HEIGHT, SIDEWALK_SURFACE_HEIGHT } from './geometry.js';

// Ground illumination is instanced. Only the nearest four street lights use
// actual point lights; distant lamps and cars never add unbounded light cost.
export class NightLights {
  constructor(scene) {
    this.scene=scene;
    this.pivot=new THREE.Object3D();
    this.material=new THREE.ShaderMaterial({
      transparent:true, depthWrite:false, blending:THREE.AdditiveBlending,
      uniforms:{strength:{value:0}},
      vertexShader:`varying vec2 vUv; void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);}`,
      fragmentShader:`uniform float strength;varying vec2 vUv;void main(){vec2 p=vUv*2.-1.;float a=pow(max(0.,1.-dot(p,p)),2.);gl_FragColor=vec4(vec3(1.,.64,.28),a*strength);}`,
    });
    this.pools=new THREE.InstancedMesh(new THREE.PlaneGeometry(1,1),this.material,48);
    this.pools.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.pools.frustumCulled=false;this.pools.count=0;this.pools.visible=false;scene.add(this.pools);
    this.beamMaterial=new THREE.ShaderMaterial({
      transparent:true, depthWrite:false, blending:THREE.AdditiveBlending,
      uniforms:{strength:{value:0}},
      vertexShader:this.material.vertexShader,
      fragmentShader:`uniform float strength;varying vec2 vUv;void main(){float w=mix(.50,.105,vUv.y);float edge=1.-smoothstep(w*.27,w,abs(vUv.x-.5));float fade=smoothstep(0.,.26,vUv.y)*(1.-smoothstep(.86,1.,vUv.y));float a=edge*fade*mix(.40,1.,vUv.y);gl_FragColor=vec4(.88,.94,1.,a*strength);}`,
    });
    this.beams=new THREE.InstancedMesh(new THREE.PlaneGeometry(1,1),this.beamMaterial,48);
    this.beams.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.beams.frustumCulled=false;this.beams.count=0;this.beams.visible=false;scene.add(this.beams);
    this.brakes=new THREE.InstancedMesh(new THREE.BoxGeometry(.3,.16,.025),new THREE.MeshBasicMaterial({color:'#ffffff',toneMapped:false}),48);
    this.brakes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);this.brakes.frustumCulled=false;this.brakes.count=0;this.brakes.visible=false;scene.add(this.brakes);
    this.points=Array.from({length:4},()=>{
      const light=new THREE.PointLight('#ffce8c',0,10,2);light.visible=false;scene.add(light);return light;
    });
    this.brakeColor=new THREE.Color('#ff5942');
    this.tailColor=new THREE.Color('#a92725');
    this.signalColor=new THREE.Color('#ffc14c');
    this.signalTime=0;
    this.overlays=[this.pools,this.beams];
  }

  update(environment,world,objects,playerZ,quality,dt=0) {
    this.signalTime=(this.signalTime+Math.max(0,dt))%1.0;
    const level=Math.max(environment.night || 0,(environment.fog || 0)*.3,(environment.rain || 0)*.18);
    const strength=THREE.MathUtils.clamp((level-.02)/.98,0,1);
    const lamps=strength>0?(world.getStreetLights?.(playerZ,110) || []):[];
    this.material.uniforms.strength.value=strength*.26;
    this.beamMaterial.uniforms.strength.value=strength*(.22+(environment.wetness||0)*.12);
    let count=0;
    for(const lamp of lamps) {
      if(count>=48)break;
      this.pivot.position.set(lamp.x,groundHeight(lamp.z)+SIDEWALK_SURFACE_HEIGHT+.025,lamp.z);
      this.pivot.rotation.set(-Math.PI/2+ROAD_ANGLE,0,0);this.pivot.scale.set(4.9,6.8,1);
      this.pivot.updateMatrix();this.pools.setMatrixAt(count++,this.pivot.matrix);
    }
    this.pools.count=count;this.pools.visible=count>0;this.pools.instanceMatrix.needsUpdate=count>0;
    count=0;
    for(const car of objects) {
      if(strength===0||car.type!=='car'||Math.abs(car.z-playerZ)>85||count>=48)continue;
      const yaw=carYaw(car),sin=Math.sin(yaw),cos=Math.cos(yaw),direction=car.direction<0?-1:1;
      // Two optical cones, each starting in front of its own headlamp.
      for(const side of [-1,1]){
        const localSide=side*direction;
        const z=car.z+6.15*cos-localSide*.67*sin;
        this.pivot.position.set(car.x+localSide*.67*cos+6.15*sin,groundHeight(z)+ROAD_SURFACE_HEIGHT+.025,z);
        this.pivot.rotation.set(-Math.PI/2+ROAD_ANGLE,0,yaw);
        this.pivot.scale.set(2.5,9,1);this.pivot.updateMatrix();
        this.beams.setMatrixAt(count++,this.pivot.matrix);
      }
    }
    this.beams.count=count;this.beams.visible=count>0;this.beams.instanceMatrix.needsUpdate=count>0;
    count=0;
    for(const car of objects) {
      if(car.type!=='car'||Math.abs(car.z-playerZ)>85||(!car.braking&&strength<.35)||count>=46)continue;
      for(const side of [-1,1]){
        this.pivot.rotation.set(ROAD_ANGLE,carYaw(car),0);
        // Use the car's exact pitch/yaw transform, keeping each glowing insert
        // attached to the rear lens in either direction on the sloping road.
        this.pivot.position.set(side*.67,.74,-1.742).applyQuaternion(this.pivot.quaternion);
        this.pivot.position.x+=car.x;
        this.pivot.position.y+=groundHeight(car.z)+ROAD_SURFACE_HEIGHT;
        this.pivot.position.z+=car.z;
        this.pivot.scale.setScalar(car.braking?1:.82);this.pivot.updateMatrix();
        this.brakes.setColorAt(count,car.braking?this.brakeColor:this.tailColor);
        this.brakes.setMatrixAt(count++,this.pivot.matrix);
      }
    }
    // Reuse the existing bounded lens batch for turn indicators. Brake
    // lights retain priority if the visible traffic pool is unusually full.
    if(this.signalTime<.55)for(const car of objects){
      const side=car.driver?.signal;
      if(car.type!=='car'||!side||Math.abs(car.z-playerZ)>85||count>=47)continue;
      for(const [x,y,z,w,h] of [[side*.84,.73,1.765,.25,.45],[side*.67,.795,-1.77,.60,.21]]){
        this.pivot.rotation.set(ROAD_ANGLE,carYaw(car),0);
        this.pivot.position.set(x,y,z).applyQuaternion(this.pivot.quaternion);
        this.pivot.position.x+=car.x;this.pivot.position.y+=groundHeight(car.z)+ROAD_SURFACE_HEIGHT;
        this.pivot.position.z+=car.z;
        this.pivot.scale.set(w,h,1);this.pivot.updateMatrix();
        this.brakes.setColorAt(count,this.signalColor);this.brakes.setMatrixAt(count++,this.pivot.matrix);
      }
    }
    this.brakes.count=count;this.brakes.visible=count>0;this.brakes.instanceMatrix.needsUpdate=count>0;
    if(this.brakes.instanceColor)this.brakes.instanceColor.needsUpdate=count>0;
    const nearest=lamps.sort((a,b)=>Math.abs(a.z-playerZ-10)-Math.abs(b.z-playerZ-10));
    this.points.forEach((light,i)=>{
      const lamp=nearest[i];
      if(lamp)light.position.set(lamp.x,lamp.y-.18,lamp.z);
      // Intensity zero alone still produces four point-light shader branches.
      light.visible=Boolean(lamp&&quality!=='performance'&&strength>0);
      light.intensity=light.visible?strength*17:0;
    });
  }

  dispose() {
    this.scene.remove(this.pools,this.beams,this.brakes,...this.points);
    this.pools.geometry.dispose();this.beams.geometry.dispose();
    this.material.dispose();this.beamMaterial.dispose();
    this.brakes.geometry.dispose();this.brakes.material.dispose();
  }
}
