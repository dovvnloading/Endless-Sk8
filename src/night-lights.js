import { carYaw } from './collision.js';
import * as THREE from 'three';
import { groundHeight, ROAD_ANGLE, ROAD_SURFACE_HEIGHT, SIDEWALK_SURFACE_HEIGHT } from './geometry.js';

export const NIGHT_LIGHT_BUDGET = Object.freeze({ pools: 48, beams: 48, brakes: 48, halos: 144, reflections: 96, points: 4 });

// Illumination and optical spill use fixed-capacity instance batches. Only
// the nearest four street lights use actual point lights; a longer run never
// adds a light or allocates another glow mesh. Billboard depth testing keeps
// the glow behind buildings, and the HDR core feeds the shared bloom pass.
export class NightLights {
  constructor(scene) {
    this.scene=scene;
    this.pivot=new THREE.Object3D();
    this.warm=new THREE.Color(1,.59,.23);
    this.cool=new THREE.Color(.66,.83,1);
    this.red=new THREE.Color(1,.055,.018);
    this.material=new THREE.ShaderMaterial({
      transparent:true, depthWrite:false, blending:THREE.AdditiveBlending,
      uniforms:{strength:{value:0}},
      vertexShader:`varying vec2 vUv; void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);}`,
      fragmentShader:`uniform float strength;varying vec2 vUv;void main(){
        vec2 p=vUv*2.-1.;float r=dot(p,p);
        float a=exp(-r*3.8)*(1.-smoothstep(.52,1.,r));
        vec3 color=mix(vec3(1.,.45,.16),vec3(1.,.73,.39),exp(-r*12.));
        gl_FragColor=vec4(color,a*strength);}`,
    });
    this.pools=new THREE.InstancedMesh(new THREE.PlaneGeometry(1,1),this.material,NIGHT_LIGHT_BUDGET.pools);
    this.pools.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.pools.frustumCulled=false;this.pools.count=0;this.pools.visible=false;scene.add(this.pools);
    this.beamMaterial=new THREE.ShaderMaterial({
      transparent:true, depthWrite:false, blending:THREE.AdditiveBlending,
      uniforms:{strength:{value:0}},
      vertexShader:this.material.vertexShader,
      fragmentShader:`uniform float strength;varying vec2 vUv;void main(){float w=mix(.50,.105,vUv.y);float edge=1.-smoothstep(w*.27,w,abs(vUv.x-.5));float fade=smoothstep(0.,.26,vUv.y)*(1.-smoothstep(.86,1.,vUv.y));float a=edge*fade*mix(.40,1.,vUv.y);gl_FragColor=vec4(.88,.94,1.,a*strength);}`,
    });
    this.beams=new THREE.InstancedMesh(new THREE.PlaneGeometry(1,1),this.beamMaterial,NIGHT_LIGHT_BUDGET.beams);
    this.beams.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.beams.frustumCulled=false;this.beams.count=0;this.beams.visible=false;scene.add(this.beams);
    this.brakes=new THREE.InstancedMesh(new THREE.BoxGeometry(.3,.16,.025),new THREE.MeshBasicMaterial({color:'#ffffff',toneMapped:false}),NIGHT_LIGHT_BUDGET.brakes);
    this.brakes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);this.brakes.frustumCulled=false;this.brakes.count=0;this.brakes.visible=false;scene.add(this.brakes);
    this.haloMaterial=new THREE.ShaderMaterial({
      transparent:true,depthWrite:false,depthTest:true,blending:THREE.AdditiveBlending,
      uniforms:{strength:{value:0}},
      vertexShader:`varying vec2 vUv;varying vec3 vGlowColor;void main(){
        vUv=uv;vGlowColor=instanceColor;
        vec4 center=modelViewMatrix*instanceMatrix*vec4(0.,0.,0.,1.);
        vec2 size=vec2(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz));
        center.xy+=position.xy*size;gl_Position=projectionMatrix*center;}`,
      fragmentShader:`uniform float strength;varying vec2 vUv;varying vec3 vGlowColor;void main(){
        vec2 p=vUv*2.-1.;float r=dot(p,p);
        float halo=exp(-r*5.8)*(1.-smoothstep(.58,1.,r));
        float core=exp(-r*95.);
        float star=pow(max(0.,1.-abs(p.x)*22.),3.)*exp(-abs(p.y)*7.)
                  +pow(max(0.,1.-abs(p.y)*22.),3.)*exp(-abs(p.x)*7.);
        gl_FragColor=vec4(vGlowColor*2.3,(halo*.14+core*.48+star*.045)*strength);}`,
    });
    this.halos=new THREE.InstancedMesh(new THREE.PlaneGeometry(1,1),this.haloMaterial,NIGHT_LIGHT_BUDGET.halos);
    this.halos.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.halos.frustumCulled=false;this.halos.count=0;this.halos.visible=false;scene.add(this.halos);
    this.reflectionMaterial=new THREE.ShaderMaterial({
      transparent:true,depthWrite:false,depthTest:true,blending:THREE.AdditiveBlending,
      uniforms:{strength:{value:0}},
      vertexShader:`varying vec2 vUv;varying vec3 vGlowColor;void main(){vUv=uv;vGlowColor=instanceColor;gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);}`,
      fragmentShader:`uniform float strength;varying vec2 vUv;varying vec3 vGlowColor;void main(){
        vec2 p=vUv*2.-1.;float r=dot(p,p);
        float envelope=exp(-p.x*p.x*7.-abs(p.y)*2.6)*(1.-smoothstep(.55,1.,r));
        float broadPhase=p.y*57.+sin(p.y*19.)*2.;
        float finePhase=p.y*123.;
        float broadResolved=1.-smoothstep(1.5,4.,fwidth(broadPhase));
        float fineResolved=1.-smoothstep(1.5,4.,fwidth(finePhase));
        float ripples=.79+.11*sin(broadPhase)*broadResolved+.05*sin(finePhase)*fineResolved;
        gl_FragColor=vec4(vGlowColor,envelope*ripples*strength);}`,
    });
    this.reflections=new THREE.InstancedMesh(new THREE.PlaneGeometry(1,1),this.reflectionMaterial,NIGHT_LIGHT_BUDGET.reflections);
    this.reflections.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.reflections.frustumCulled=false;this.reflections.count=0;this.reflections.visible=false;scene.add(this.reflections);
    this.points=Array.from({length:NIGHT_LIGHT_BUDGET.points},()=>{
      const light=new THREE.PointLight('#ffce8c',0,10,2);light.visible=false;scene.add(light);return light;
    });
    this.brakeColor=new THREE.Color('#ff5942');
    this.tailColor=new THREE.Color('#a92725');
    this.signalColor=new THREE.Color('#ffc14c');
    this.signalTime=0;
    this.overlays=[this.pools,this.beams,this.halos,this.reflections];
    this.haloCount=0;this.reflectionCount=0;
  }

  addHalo(x,y,z,size,color) {
    if(this.haloCount>=NIGHT_LIGHT_BUDGET.halos)return;
    this.pivot.position.set(x,y,z);this.pivot.rotation.set(0,0,0);this.pivot.scale.set(size,size,1);
    this.pivot.updateMatrix();this.halos.setMatrixAt(this.haloCount,this.pivot.matrix);
    this.halos.setColorAt(this.haloCount++,color);
  }

  addReflection(x,z,width,length,color,yaw=0) {
    if(this.reflectionCount>=NIGHT_LIGHT_BUDGET.reflections)return;
    this.pivot.position.set(x,groundHeight(z)+ROAD_SURFACE_HEIGHT+.018,z);
    this.pivot.rotation.set(-Math.PI/2+ROAD_ANGLE,0,yaw);this.pivot.scale.set(width,length,1);
    this.pivot.updateMatrix();this.reflections.setMatrixAt(this.reflectionCount,this.pivot.matrix);
    this.reflections.setColorAt(this.reflectionCount++,color);
  }

  update(environment,world,objects,playerZ,quality,dt=0) {
    this.signalTime=(this.signalTime+Math.max(0,dt))%1.0;
    const level=Math.max(environment.night || 0,(environment.fog || 0)*.3,(environment.rain || 0)*.18);
    const strength=THREE.MathUtils.clamp((level-.02)/.98,0,1);
    const lamps=strength>0?(world.getStreetLights?.(playerZ,110) || []):[];
    const wetness=THREE.MathUtils.clamp(environment.wetness||0,0,1);
    const mist=THREE.MathUtils.clamp((environment.fog||0)+(environment.rain||0)*.3,0,1);
    const wetReflections=strength>0&&wetness>.02&&quality!=='performance';
    this.haloCount=0;this.reflectionCount=0;
    this.material.uniforms.strength.value=strength*.34;
    this.beamMaterial.uniforms.strength.value=strength*(.22+(environment.wetness||0)*.12);
    this.haloMaterial.uniforms.strength.value=strength*(.92+mist*.35);
    this.reflectionMaterial.uniforms.strength.value=strength*wetness*.35;
    let count=0;
    for(const lamp of lamps) {
      if(count>=NIGHT_LIGHT_BUDGET.pools)break;
      this.pivot.position.set(lamp.x,groundHeight(lamp.z)+SIDEWALK_SURFACE_HEIGHT+.025,lamp.z);
      this.pivot.rotation.set(-Math.PI/2+ROAD_ANGLE,0,0);this.pivot.scale.set(5.8,7.6,1);
      this.pivot.updateMatrix();this.pools.setMatrixAt(count++,this.pivot.matrix);
      this.addHalo(lamp.x,lamp.y+.12,lamp.z,2.8+mist*1.3,this.warm);
      if(wetReflections)this.addReflection(lamp.x*.72,lamp.z+.9,2.2,7.5,this.warm);
    }
    this.pools.count=count;this.pools.visible=count>0;this.pools.instanceMatrix.needsUpdate=count>0;
    count=0;
    for(const car of objects) {
      if(strength===0||car.type!=='car'||Math.abs(car.z-playerZ)>85||count+2>NIGHT_LIGHT_BUDGET.beams)continue;
      const yaw=carYaw(car),sin=Math.sin(yaw),cos=Math.cos(yaw),direction=car.direction<0?-1:1;
      for(const side of [-1,1]){
        const localSide=side*direction;
        const z=car.z+6.15*cos-localSide*.67*sin;
        this.pivot.position.set(car.x+localSide*.67*cos+6.15*sin,groundHeight(z)+ROAD_SURFACE_HEIGHT+.025,z);
        this.pivot.rotation.set(-Math.PI/2+ROAD_ANGLE,0,yaw);
        this.pivot.scale.set(2.5,9,1);this.pivot.updateMatrix();
        this.beams.setMatrixAt(count++,this.pivot.matrix);
      }
      for(const side of [-1,1]){
        this.pivot.rotation.set(ROAD_ANGLE,yaw,0);
        this.pivot.position.set(side*.67,.84,1.747).applyQuaternion(this.pivot.quaternion);
        this.pivot.position.x+=car.x;
        this.pivot.position.y+=groundHeight(car.z)+ROAD_SURFACE_HEIGHT;
        this.pivot.position.z+=car.z;
        this.addHalo(this.pivot.position.x,this.pivot.position.y,this.pivot.position.z,1.2+mist*.6,this.cool);
      }
      if(wetReflections)this.addReflection(car.x+3.6*sin,car.z+3.6*cos,2.4,5.8,this.cool,yaw);
    }
    this.beams.count=count;this.beams.visible=count>0;this.beams.instanceMatrix.needsUpdate=count>0;
    count=0;
    for(const car of objects) {
      if(car.type!=='car'||Math.abs(car.z-playerZ)>85||(!car.braking&&strength<.35)||count+2>NIGHT_LIGHT_BUDGET.brakes)continue;
      const yaw=carYaw(car),sin=Math.sin(yaw),cos=Math.cos(yaw);
      for(const side of [-1,1]){
        this.pivot.rotation.set(ROAD_ANGLE,yaw,0);
        this.pivot.position.set(side*.67,.74,-1.742).applyQuaternion(this.pivot.quaternion);
        this.pivot.position.x+=car.x;
        this.pivot.position.y+=groundHeight(car.z)+ROAD_SURFACE_HEIGHT;
        this.pivot.position.z+=car.z;
        this.pivot.scale.setScalar(car.braking?1:.82);this.pivot.updateMatrix();
        this.brakes.setColorAt(count,car.braking?this.brakeColor:this.tailColor);
        this.brakes.setMatrixAt(count++,this.pivot.matrix);
        if(strength>0)this.addHalo(this.pivot.position.x,this.pivot.position.y,this.pivot.position.z,car.braking?1.1:.7,this.red);
      }
      if(wetReflections)this.addReflection(car.x-2.6*sin,car.z-2.6*cos,1.7,car.braking?4.2:2.8,this.red,yaw);
    }
    // Reuse the existing bounded lens batch for turn indicators. Brake
    // lights retain priority if the visible traffic pool is unusually full.
    if(this.signalTime<.55)for(const car of objects){
      const side=car.driver?.signal;
      if(car.type!=='car'||!side||Math.abs(car.z-playerZ)>85||count+2>NIGHT_LIGHT_BUDGET.brakes)continue;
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
    for(const [mesh,size] of [[this.halos,this.haloCount],[this.reflections,this.reflectionCount]]){
      mesh.count=size;mesh.visible=size>0;mesh.instanceMatrix.needsUpdate=size>0;
      if(mesh.instanceColor){mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);mesh.instanceColor.needsUpdate=size>0;}
    }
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
    this.scene.remove(this.pools,this.beams,this.brakes,this.halos,this.reflections,...this.points);
    for(const mesh of [this.pools,this.beams,this.brakes,this.halos,this.reflections]){
      // Three owns instanceMatrix/instanceColor on the object, not geometry.
      mesh.dispose();
      mesh.geometry.dispose();mesh.material.dispose();
    }
  }
}
