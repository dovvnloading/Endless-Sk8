import { COLLISION, footprint, footprintsOverlap, sweepBox, MAX_DRIVER_YAW } from './collision.js';
import { carClearanceHeight, CITY_BLOCK_LENGTH } from './geometry.js';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const LANE = 3.25, DECISION_TIME = .20, SIGNAL_TIME = .65;
const PROFILES = [
  {name:'cautious', gap:1.45, acceleration:1.25, patience:.95, turn:.82},
  {name:'commuter', gap:1.12, acceleration:1.7, patience:.72, turn:1},
  {name:'assertive', gap:.93, acceleration:2.0, patience:.48, turn:1.08},
];
const velocity = o => o.type === 'car' || o.type === 'rider' ? o.speed || 0 : 0;

export function canPlaceSolid(candidate, objects) {
  if (!footprint(candidate)) return true;
  return !objects.some(other => !other.collected && footprintsOverlap(candidate, other, COLLISION.spawnGap));
}

function initialize(car) {
  if (!Number.isFinite(car.cruiseSpeed)) car.cruiseSpeed = Number.isFinite(car.speed) ? car.speed : 0;
  car.direction = Math.sign(car.cruiseSpeed) || car.direction || 1;
  if (!car.autonomous || car.driver) return;
  const profile = ((Math.trunc(car.id || 0)%PROFILES.length)+PROFILES.length)%PROFILES.length;
  const home = car.direction * LANE;
  car.driver = {
    profile, personality:PROFILES[profile].name, home, target:car.x,
    mode:'cruise', decision:0, signalTime:0, signal:0,
    cooldown:Math.abs(car.x-home)>.2 ? .85 : 0, lateralSpeed:0,
    yaw:0, reason:'clear road',
  };
}

function lowRider(car, rider) {
  if (!rider) return null;
  const y = rider.y ?? 0, roof = carClearanceHeight(car.variant);
  // An ollie passing safely above the roof is not a ground hazard, but a
  // descending skater about to land in front of the driver still is.
  if (y > roof + .10 && !((rider.vy || 0) < 0 &&
      y + rider.vy*.45 - .5*17.5*.45*.45 < roof+.10)) return null;
  return {type:'rider',x:rider.x,z:rider.z,speed:rider.speed||0,velocityX:rider.velocityX||0,y};
}

function nearestAhead(car, solids, rider, x=car.x, lookSide=0) {
  const body=footprint(car), dir=car.direction;
  let nearest=null;
  for(const other of solids){
    if(other===car)continue;
    const shape=footprint(other), ahead=(other.z-car.z)*dir;
    if(ahead<=0)continue;
    const reach=body.halfWidth+shape.halfWidth+.12;
    // Predict an object already steering across our nose, rather than
    // treating the road as isolated, static lanes.
    const vx=other.driver?.lateralSpeed || 0;
    const low=Math.min(other.x,other.x+vx*.55), high=Math.max(other.x,other.x+vx*.55);
    const min=Math.min(x,x+lookSide), max=Math.max(x,x+lookSide);
    if(low>=max+reach||high<=min-reach)continue;
    const gap=ahead-body.halfLength-shape.halfLength-COLLISION.trafficGap;
    if(!nearest||gap<nearest.gap)nearest={other,gap,speed:velocity(other)*dir};
  }
  if(rider){
    const ahead=(rider.z-car.z)*dir;
    const reach=body.halfWidth+COLLISION.rider.halfWidth+.16;
    const projected=clamp(rider.x+(rider.velocityX||0)*.55,-5.44,5.44);
    if(ahead>0&&Math.min(rider.x,projected)<Math.max(x,x+lookSide)+reach&&
      Math.max(rider.x,projected)>Math.min(x,x+lookSide)-reach){
      const gap=ahead-body.halfLength-COLLISION.rider.halfLength-.50;
      if(!nearest||gap<nearest.gap)nearest={other:rider,gap,speed:velocity(rider)*dir};
    }
  }
  return nearest;
}

// Predict front AND rear closing gaps over the intended manoeuvre. Cars
// advertise their target during the signalling phase, so a later planner
// sees already-reserved space rather than choosing the same merge gap.
function gapAvailable(car,lane,solids,rider,cruise,grip,visibility){
  const body=footprint(car), dir=car.direction, d=car.driver;
  const horizon=clamp(3.6+Math.abs(lane-car.x)/Math.max(.6,cruise*.21),4,9);
  const speed=Math.max(.65,Math.min(cruise,Math.abs(car.speed||0)+1.5));
  const clearance=1.0+(1-grip)*1.5+(1-visibility)*1.1+PROFILES[d.profile].gap*.45;
  function conflicts(other,shape,isRider=false){
    const target=other.driver?.target ?? other.x;
    const predictedX=isRider?clamp(other.x+(other.velocityX||0)*.9,-5.44,5.44):target;
    const reach=body.halfWidth+shape.halfWidth+.13;
    if(Math.min(other.x,predictedX)>=lane+reach||Math.max(other.x,predictedX)<=lane-reach)return false;
    const gap=other.z-car.z, rel=velocity(other)-speed*dir;
    // The closest point of the relative trajectory, including fast traffic
    // approaching from behind and a vehicle already alongside us.
    const t=Math.abs(rel)>1e-7?clamp(-gap/rel,0,isRider?Math.min(horizon,3):horizon):0;
    const closest=Math.abs(gap+rel*t);
    return closest<body.halfLength+shape.halfLength+clearance;
  }
  for(const other of solids)if(other!==car&&conflicts(other,footprint(other)))return false;
  if(rider&&conflicts(rider,COLLISION.rider,true))return false;
  return true;
}

function beginChange(car,target,reason){
  const d=car.driver;
  d.target=target;
  // Positive signal means driver's right, not world +X for uphill cars.
  d.signal=Math.sign(target-car.x)*car.direction;
  d.signalTime=SIGNAL_TIME;
  d.mode='signal';
  d.reason=reason;
}

function decide(car,solids,rider,cruise,grip,visibility,dt){
  const d=car.driver, profile=PROFILES[d.profile];
  d.cooldown=Math.max(0,d.cooldown-dt);
  d.decision-=dt;
  if(d.mode==='signal'){
    d.signalTime=Math.max(0,d.signalTime-dt);
    if(d.signalTime===0){
      if(gapAvailable(car,d.target,solids,rider,cruise,grip,visibility))d.mode='change';
      else{
        d.target=car.x;d.mode='follow';d.signal=0;
        d.cooldown=.65;d.reason='merge gap closed';
      }
    }
    return;
  }
  if(d.mode==='change'){
    if(Math.abs(d.target-car.x)<.025&&Math.abs(d.lateralSpeed)<.10){
      d.target=car.x;d.mode='cruise';d.signal=0;
      d.cooldown=1.0+profile.patience*.6;d.reason='manoeuvre complete';
    }else return;
  }
  if(d.decision>0)return;
  d.decision=DECISION_TIME+(d.profile*.045);
  const leader=nearestAhead(car,solids,rider);
  const home=Math.abs(car.x-d.home)<.12;
  if(d.cooldown===0&&visibility>=.43){
    if(!home&&gapAvailable(car,d.home,solids,rider,cruise,grip,visibility)){
      beginChange(car,d.home,'return to travel lane');return;
    }
    if(home&&leader&&leader.speed<cruise-profile.patience&&
      leader.gap<Math.max(15,cruise*7.2+6)&&
      leader.gap>-.05&&gapAvailable(car,0,solids,rider,cruise,grip,visibility)){
      beginChange(car,0,leader.other.type==='rider'?'give skater room':'pass slower traffic');return;
    }
  }
  if(leader&&leader.gap<Math.max(10,cruise*4)&&leader.speed<cruise+.05){
    d.mode=leader.other.type==='rider'||leader.speed<-.1?'yield':'follow';
    d.reason=leader.other.type==='rider'?'skater ahead':leader.speed<-.1?'oncoming vehicle':
      leader.other.type==='car'?'slower leader':leader.other.type+' ahead';
  }else{
    d.mode='cruise';d.reason='clear road';
  }
}

function crossingLimit(car,cruise){
  // The scenery paints a crossing at local Z=1.8 in every third block,
  // beginning at block 1. Six-block recycling preserves these coordinates.
  const repeat=CITY_BLOCK_LENGTH*3, offset=CITY_BLOCK_LENGTH+1.8;
  const delta=car.z-(offset+Math.round((car.z-offset)/repeat)*repeat);
  const dist=delta*car.direction;
  if(dist>=-12&&dist<=4)return cruise*Math.min(1,.62+Math.max(0,-dist-3)*.044);
  return cruise;
}

function speedPlan(car,solids,rider,grip,visibility,dt){
  const dir=car.direction,current=Math.max(0,(car.speed||0)*dir);
  const cruise=Math.abs(car.cruiseSpeed)*(.72+visibility*.28);
  const d=car.driver, profile=d?PROFILES[d.profile]:null;
  const headway=(profile?.gap??1.1)+(1-grip)*1.8+(1-visibility)*1.2;
  const braking=4.8*grip;
  let desired=cruise;
  if(d){
    const ahead=nearestAhead(car,solids,rider,car.x,d.mode==='change'?d.lateralSpeed*.65:0);
    if(ahead){
      const {gap,speed}=ahead, usable=Math.max(0,gap);
      const stop=Math.sqrt(Math.max(0,speed)**2+2*braking*usable);
      const follow=Math.max(0,speed+(usable-current*headway-.55)/headway);
      desired=Math.min(desired,stop,follow);
      if(speed<=.05&&usable<1.2&&current<.2)desired=0;
    }
    const limit=crossingLimit(car,cruise);
    if(limit<desired){
      desired=limit;
      if(d.mode==='cruise'){d.reason='pedestrian crossing';}
    }
  }else{
    // Scripted fixtures and deliberately parked obstacles still use the
    // same conservative following controller, without autonomous steering.
    const candidates=rider?[...solids,rider]:solids;
    for(const other of candidates){
      if(other===car)continue;
      const body=footprint(other);
      if(Math.abs(car.x-other.x)>=footprint(car).halfWidth+body.halfWidth+.12)continue;
      const ahead=(other.z-car.z)*dir;
      if(ahead<=0)continue;
      const gap=ahead-footprint(car).halfLength-body.halfLength-COLLISION.trafficGap;
      const leading=velocity(other)*dir, usable=Math.max(0,gap);
      desired=Math.min(desired,Math.sqrt(Math.max(0,leading)**2+2*braking*usable),
        Math.max(0,leading+(usable-current*headway-.55)/headway));
      if(leading<=.05&&usable<1.2&&current<.2)desired=0;
    }
  }
  const rate=desired<current?braking:(profile?.acceleration??1.7)*Math.sqrt(grip);
  const speed=current+clamp(desired-current,-rate*dt,rate*dt);
  car.braking=speed<cruise*.78||desired<current-.08;
  return dir*speed*dt;
}

function lateralPlan(car,travel,dt,grip){
  const d=car.driver;
  if(!d)return 0;
  if(d.mode!=='change'){d.lateralSpeed=0;return 0;}
  const diff=d.target-car.x, speed=Math.abs(travel/dt);
  // A bounded steering response; do not slide sideways when stopped.
  // Even a slow crawl can turn, but no lateral teleport is possible.
  const max=Math.min(1.06,speed*.235)*Math.sqrt(grip)*PROFILES[d.profile].turn;
  const target=clamp(diff*1.7,-max,max);
  const vx=d.lateralSpeed+clamp(target-d.lateralSpeed,-2.0*grip*dt,2.0*grip*dt);
  const move=clamp(vx*dt,Math.min(0,diff),Math.max(0,diff));
  return move;
}

// Use the swept horizontal interval for every pair. Reject newly intrusive
// lateral moves before resolving longitudinal queues. All reductions are
// monotonic and bounded; pre-existing fixture overlaps are never worsened.
function constrain(ordered,cars,moves){
  const iterations=cars.length+2;
  for(let pass=0;pass<iterations;pass++){
    let changed=false;
    for(let i=0;i<ordered.length;i++)for(let j=i+1;j<ordered.length;j++){
      const a=ordered[i],b=ordered[j];
      if(a.type!=='car'&&b.type!=='car')continue;
      const aa=footprint(a),bb=footprint(b);
      const ma=moves.get(a),mb=moves.get(b);
      const ax=ma?.x||0,bx=mb?.x||0,az=ma?.z||0,bz=mb?.z||0;
      const sx=b.x-a.x,ex=sx+bx-ax,reach=aa.halfWidth+bb.halfWidth+.08;
      if(Math.min(sx,ex)>=reach||Math.max(sx,ex)<=-reach)continue;
      const gap=b.z-a.z-aa.halfLength-bb.halfLength-COLLISION.trafficGap;
      if(Math.abs(sx)>=reach&&az-bz>gap-1e-10){
        if(ax!==0){ma.x=0;changed=true;}
        if(bx!==0){mb.x=0;changed=true;}
        continue;
      }
      if(az-bz<=gap+1e-10)continue;
      const inwardA=Math.max(0,az),inwardB=Math.max(0,-bz),closing=inwardA+inwardB;
      if(closing<=1e-10)continue;
      const allowance=Math.max(0,gap+Math.max(0,bz)+Math.max(0,-az));
      const ratio=Math.min(1,allowance/closing);
      if(inwardA>0){ma.z=az*ratio;changed=true;}
      if(inwardB>0){mb.z=bz*ratio;changed=true;}
    }
    if(!changed)break;
  }
}

export function stepTraffic(objects,dt,environment={},rider=null,riderPrevious=null){
  if(!Number.isFinite(dt)||dt<=0)return;
  const grip=clamp(environment.grip??1,.45,1),visibility=clamp(environment.visibility??1,.25,1);
  const solids=objects.filter(object=>!object.collected&&footprint(object)).sort((a,b)=>(a.id??0)-(b.id??0));
  const cars=solids.filter(object=>object.type==='car').sort((a,b)=>(a.id??0)-(b.id??0));
  const moves=new Map(), perceived=new Map();
  for(const object of objects){object.previousX=object.x;object.previousZ=object.z;}
  for(const car of cars)initialize(car);
  // Decision phase reads the same positions/velocities; intentions are
  // reserved in stable ID order, so replay does not depend on array order.
  for(const car of cars){
    const seen=lowRider(car,rider);
    perceived.set(car,seen);
    if(car.driver)decide(car,solids,seen,Math.abs(car.cruiseSpeed)*(.72+visibility*.28),grip,visibility,dt);
  }
  for(const car of cars){
    const seen=perceived.get(car);
    const z=speedPlan(car,solids,seen,grip,visibility,dt);
    let x=lateralPlan(car,z,dt,grip);
    if(x&&seen){
      const body=footprint(car),prev=riderPrevious||seen;
      // Never create a lateral contact that a straight, predictable driver
      // would have avoided. The player can still skate into a vehicle.
      const args=[prev.x-car.x,prev.z-car.z,seen.x-car.x,seen.z-car.z-z,
        body.halfWidth+COLLISION.rider.halfWidth+.04,body.halfLength+COLLISION.rider.halfLength+.04];
      if(!sweepBox(...args)&&sweepBox(args[0],args[1],args[2]-x,args[3],args[4],args[5]))x=0;
    }
    moves.set(car,{x,z});
  }
  constrain(solids.slice().sort((a,b)=>a.z-b.z||a.id-b.id),cars,moves);
  for(const car of cars){
    const m=moves.get(car),d=car.driver;
    // A vehicle held by the safety constraint cannot strafe in place.
    if(d&&Math.abs(m.z)<1e-8)m.x=0;
    if(Math.abs(m.z)<Math.abs(car.speed||0)*dt-1e-7)car.braking=true;
    car.x+=m.x;car.z+=m.z;car.speed=m.z/dt;
    if(d){
      d.lateralSpeed=m.x/dt;
      const target=clamp(Math.atan2(d.lateralSpeed*car.direction,Math.max(.05,Math.abs(car.speed))),-MAX_DRIVER_YAW,MAX_DRIVER_YAW);
      d.yaw+=(target-d.yaw)*(1-Math.exp(-dt*6));
    }
  }
}
