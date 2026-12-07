import { groundHeight, ROAD_ANGLE } from './geometry.js';
import { createMarineCraft } from './actors.js';

// Separate shipping lanes keep the moving fleet clear of the piers and one
// another. The compact view-relative window recycles craft beyond the camera;
// paths remain in world space while the rider advances.
export const HARBOR_WATER_HEIGHT=-.605;
export const HARBOR_BOUNDS=Object.freeze([-62,96]);
export const HARBOR_ROUTES=Object.freeze([
  Object.freeze({x:54.9,z:25,speed:1.75}),
  Object.freeze({x:57.8,z:54,speed:-3.25}),
  Object.freeze({x:60.9,z:-12,speed:2.45}),
  Object.freeze({x:64.0,z:78,speed:-1.90}),
  Object.freeze({x:67.2,z:6,speed:1.10}),
]);
const wrap=(n,period)=>((n%period)+period)%period;

export class HarborTraffic {
  constructor(scene){
    this.craft=HARBOR_ROUTES.map((route,i)=>{
      const model=createMarineCraft(i);
      scene.add(model);
      return model;
    });
    this.reset();
  }
  reset(){
    this.elapsed=0;
    this.chop=0;
    this.update(0,0,false);
  }
  update(dt,riderZ,motion=true,weather={}){
    if(!Number.isFinite(riderZ))return;
    if(motion&&Number.isFinite(dt)&&dt>0){
      const step=Math.min(dt,.25);
      this.elapsed+=step;
      // Ease into rougher water with the same wind and rain used on land.
      // Clamp to keep the boat hulls and wakes within their lane envelopes.
      const wind=Number.isFinite(weather.wind)?weather.wind:.35;
      const rain=Number.isFinite(weather.rain)?weather.rain:0;
      const target=Math.max(0,Math.min(1,(wind-.35)*.75+rain*.25));
      this.chop+=(target-this.chop)*(1-Math.exp(-step*.85));
    }
    const t=this.elapsed,[behind,ahead]=HARBOR_BOUNDS,span=ahead-behind;
    for(let i=0;i<this.craft.length;i++){
      const root=this.craft[i],route=HARBOR_ROUTES[i],phase=i*1.67;
      const z=riderZ+behind+wrap(route.z+t*route.speed-riderZ-behind,span);
      const x=route.x+.14*Math.sin(t*.55+phase);
      const yaw=(route.speed<0?Math.PI:0)+.035*Math.cos(t*.55+phase);
      root.position.set(x,groundHeight(z)+HARBOR_WATER_HEIGHT,z);
      root.rotation.set(ROAD_ANGLE,yaw,0);
      const boat=root.userData.craft;
      const lightCraft=i===0||i===3||i===4?1:.72;
      boat.position.y=(.025+this.chop*.018*lightCraft)*Math.sin(t*1.3+phase);
      boat.rotation.z=(.018+this.chop*.009*lightCraft)*Math.sin(t*1.1+phase);
      boat.rotation.x=(.013+this.chop*.007*lightCraft)*Math.cos(t*.85+phase);
      const wake=root.userData.wake;
      wake.visible=motion;
      // Breathe the foam inside the original footprint instead of spawning
      // new particles or growing its width beyond the shipping lane.
      const pulse=.5+.5*Math.sin(t*1.2+i*1.7);
      wake.scale.set(.84+.12*pulse+.04*this.chop,1,.82+.13*pulse+.05*this.chop);
    }
  }
}
