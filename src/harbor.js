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
    this.update(0,0,false);
  }
  update(dt,riderZ,motion=true){
    if(!Number.isFinite(riderZ))return;
    if(motion&&Number.isFinite(dt)&&dt>0)this.elapsed+=Math.min(dt,.25);
    const t=this.elapsed,[behind,ahead]=HARBOR_BOUNDS,span=ahead-behind;
    for(let i=0;i<this.craft.length;i++){
      const root=this.craft[i],route=HARBOR_ROUTES[i],phase=i*1.67;
      const z=riderZ+behind+wrap(route.z+t*route.speed-riderZ-behind,span);
      const x=route.x+.14*Math.sin(t*.55+phase);
      const yaw=(route.speed<0?Math.PI:0)+.035*Math.cos(t*.55+phase);
      root.position.set(x,groundHeight(z)+HARBOR_WATER_HEIGHT,z);
      root.rotation.set(ROAD_ANGLE,yaw,0);
      const boat=root.userData.craft;
      boat.position.y=.025*Math.sin(t*1.3+phase);
      boat.rotation.z=.018*Math.sin(t*1.1+phase);
      boat.rotation.x=.013*Math.cos(t*.85+phase);
      root.userData.wake.visible=motion;
    }
  }
}
