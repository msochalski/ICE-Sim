/* vehicle.c - a car (or motorcycle, kart, truck) on the road, with a driver who works the clutch. */
#include "vehicle.h"
#define GRAV 9.81             /* m/s2 */
#define AIR_RHO 1.184         /* kg/m3 at 25 C */
/* All [T] */
static const struct{double shaft,damp,hold,bmep,open,down,close,bite,span,lock,lift,cool,brake,trac;}CAR={
  .shaft=0.4,                 /* rad  twist of the drive shafts at the wheels under full torque in first gear */
  .damp=0.25,                 /* -    damping ratio of the engine against the shafts. The jerking in low gears comes from here */
  .hold=1.8,                  /* -    torque the closed clutch can carry, times the engine's own */
  .bmep=13e5,                 /* Pa   mean pressure of a good engine without boost, to size clutch and shafts */
  .open=0.05,                 /* s    clutch opens */
  .down=0.7,                  /* s    most the driver waits for the engine to reach the higher speed of a lower gear */
  .close=0.15,                /* s    clutch closes. After a change up it drags the engine down to the new speed */
  .bite=0.42,                 /* -    engine speed at which the clutch starts to grip at full pedal, share of the redline */
  .span=0.12,                 /* -    share of the redline over which it then grips fully */
  .lock=0.015,                /* -    slip below this share of the redline counts as closed */
  .lift=0.08,                 /* s    the foot goes back down */
  .cool=0.5,                  /* s    the automatic waits this long between two changes */
  .brake=0.9,                 /* g    full braking */
  .trac=0.06};                /* -    slip in share of the redline at which traction control takes the gas away */

void car_init(Car*q,const Cfg*c){__builtin_memset(q,0,sizeof*q);q->gear=q->want=c->ngear>0?1:0;q->since=9;}

INL double ratio(const Cfg*c,int g){return g>0&&g<=c->ngear?c->gear[g-1]*c->final:0;}

/* the gear an automatic would choose. n = speed of the gearbox input in rpm */
static int choose(const Cfg*c,int g,double n,double pedal){
  double p=clampd((pedal-0.1)/0.8,0,1),low=c->idle+0.2*(c->redline-c->idle),up=low+(0.985*c->redline-low)*p;
  if(n>up&&g<c->ngear&&pedal>0.02&&n*c->gear[g]/c->gear[g-1]>c->idle*1.15)return g+1;
  while(g>1){double d=n*c->gear[g-2]/c->gear[g-1];if(n<c->idle*1.35||(pedal>0.02&&d<0.8*up)){g--;n=d;}else break;}
  return g;}

double car_step(Car*q,const Cfg*c,Controls*k,const Ecu*u,double w,double J,double dt){
  const double n=w*30/PI,r=c->wheelR,red=c->redline,top=c->Veq*CAR.bmep*(1+c->boost)/(4*PI)*(c->kind==KIND_TWO?1.5:1);   /* Nm, about what this engine can do */
  const double pedal=clampd(k->pedal,0,1),brake=clampd(k->brake,0,1);const int runs=k->ignition&&!u->autoStart&&n>c->idle*0.4;
  double G=ratio(c,q->gear),wi=G*q->v/r,ni=wi*30/PI;q->since+=dt;
  k->hold=q->v<0.5&&brake>0.1;
  /* which gear */
  if(q->phase==SHIFT_NONE){
    int g=q->gear;if(k->autoShift){if(q->since>CAR.cool)g=q->gear<1?1:q->v<0.5?1:q->locked?choose(c,q->gear,ni,pedal):ni>0&&q->gear>1&&ni<c->idle*1.35?q->gear-1:q->gear;k->gear=g;}
    else g=k->gear<0?0:k->gear>c->ngear?c->ngear:k->gear;
    if(g>0&&g<q->gear&&ratio(c,g)*q->v/r*30/PI>1.03*red)g=q->gear;   /* too fast for that gear: it goes in as soon as the car is slow enough */
    if(g!=q->gear){q->want=g;q->timer=0;
      if(q->locked&&g>q->gear&&q->gear>0&&c->shift<CAR.open){double was=G;q->gear=g;G=ratio(c,g);wi=G*q->v/r;ni=wi*30/PI;q->twist*=was/G;q->since=0;q->gas*=0.3;}   /* an automatic or a double clutch hands over from one gear to the next */
      else q->phase=SHIFT_OPEN;}}
  /* the driver: foot and clutch */
  double gas=pedal,want,hold=ni;q->timer+=dt;
  if(q->phase==SHIFT_OPEN){
    gas=0;want=0;q->locked=0;
    if(q->timer>CAR.open+c->shift||(q->gear==0&&q->v<0.5)){q->gear=q->want;q->phase=SHIFT_NONE;q->timer=0;q->since=0;q->twist=0;G=ratio(c,q->gear);wi=G*q->v/r;ni=wi*30/PI;
      if(q->gear>0&&q->v>0.5){if(ni>n+0.03*red)q->phase=SHIFT_MATCH;else q->locked=runs&&ni>c->idle*0.95;}}
  }else if(q->phase==SHIFT_MATCH){                             /* a blip on the throttle */
    want=0;double d=ni-n;gas=clampd(d/(0.06*red),0.15,1);
    if(d<0.03*red||q->timer>CAR.down||!runs||ni<c->idle){q->phase=SHIFT_NONE;q->locked=ni>c->idle*0.95;q->since=0;}
  }else{
    if(q->locked){want=1;if(ni<c->idle*(pedal>0.02?0.95:1.1)||q->gear==0||!runs)q->locked=0;}
    if(!q->locked){                                            /* moving off: the faster the engine turns above the biting point, the firmer the clutch grips. It settles where both torques are equal */
      double bite=c->idle*1.15+pedal*dmax(0,CAR.bite*red-c->idle*1.15);hold=dmax(ni,bite+CAR.span*red);want=runs&&pedal>0.02&&!k->hold?clampd((n-bite)/(CAR.span*red),0,1):0;
      if(want>0&&m_abs(n-ni)<CAR.lock*red&&ni>c->idle)q->locked=1;}
    /* traction control: the clutch is closed, the tyres carry all they can and the engine still runs away */
    if(q->since>0.3&&pedal>0.02&&!k->hold&&q->gear>0)gas*=clampd(1-(n-hold-CAR.trac*red)/(CAR.trac*red),0,1);
  }
  if(!k->autoShift&&q->gear==0)want=0;
  q->gas+=clampd(gas-q->gas,-dt/0.02,dt/CAR.lift);if(q->phase==SHIFT_NONE&&!q->locked)q->gas=gas;
  double cl=dt/(want>q->grip?CAR.close:CAR.open);q->grip+=clampd(want-q->grip,-cl,cl);
  /* clutch and shafts: a spring that slips when the clutch or the tyres cannot hold it */
  double T=0;
  if(G>0&&q->grip>0){
    double K=top*ratio(c,1)/CAR.shaft/(G*G),D=2*CAR.damp*m_sqrt(K*J),slip=w-wi,cap=q->grip*q->grip*CAR.hold*top,road=c->mass*c->grip*GRAV*r/(G*c->driveEff);
    q->twist+=slip*dt;T=K*q->twist+D*slip;double lim=dmin(cap,road);
    if(m_abs(T)>lim){T=T>0?lim:-lim;q->twist=clampd((T-D*slip)/K,-lim/K,lim/K);}
  }else q->twist=0;
  /* the car */
  double F=T*G/r*(T>0?c->driveEff:1/c->driveEff),v=q->v,Fr=c->mass*GRAV*(c->crr+brake*CAR.brake)+0.5*AIR_RHO*c->CdA*v*v,Fs=c->mass*GRAV*k->slope/m_sqrt(1+k->slope*k->slope);
  double net=F-Fs,vn=v+net/c->mass*dt,h=Fr/c->mass*dt;vn=vn>h?vn-h:0;   /* never backwards: the driver holds the car on a hill */
  q->acc+=dt/(dt+0.05)*((vn-v)/dt-q->acc);q->v=vn;q->dist+=vn*dt;
  if(vn<=0){q->tRun=q->dist=0;}else{if(v<=0)q->t100=0;q->tRun+=dt;if(!q->t100&&vn>=100/3.6)q->t100=q->tRun;}
  return q->T=T;}
