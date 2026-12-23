#include "ecu.h"
const EcuCfg ECU={
  .closedDeg=6,        /* deg  plate angle when closed */
  .bypass=0.001,       /* -    leakage past the closed plate as a share of full throttle area */
  .refBypass=0.004,    /* -    closed-throttle area of the bare reference engine */
  .idleAir=4.6e-6,     /* s-ish  idle air area share = idleAir * displacement[m3] * idle rpm / throttle bore^2: first guess for any engine */
  .idleRotary=1.45,     /* -    a rotary loses more heat and leaks more, so it needs more mixture to idle [T] */
  .idleTwo=0.34,       /* -    a two-stroke has no valve gear to drag along and fires every turn. This is its idle screw */
  .airMin=0.4,.airMax=3.5, /* -  range of the learned factor on that first guess */
  .kp=0.8,             /* -    idle air, proportional: share of idle air per share of speed error */
  .ki=0.25,            /* 1/s  idle air, integral */
  .calm=80,            /* rpm/s  far from the idle speed the integral only learns while the speed is steady, not while the engine falls or flares */
  .dashpot=0.9,        /* -    extra idle air while the engine falls back to idle, so the plenum is not empty when it arrives */
  .ahead=0.15,         /* s    looks this far ahead while the speed falls, because the plenum fills slowly */
  .firstAir=0.35,.firstT=3,   /* -, s  more air after the start, and how fast that fades. Timing keeps the speed down meanwhile */
  .kspark=0.13,        /* deg/rpm    fast idle correction through timing */
  .dspark=0.018,       /* deg/(rpm/s) damping through timing */
  .retard=18,          /* deg  idle timing reserve, so timing can add torque as well as remove it */
  .syncDeg=540,        /* deg  crank travel before the ECU knows the engine position */
  .dfcoOn=1700,.dfcoOff=1250,  /* rpm overrun fuel cut on and off, raised for engines with a fast idle */
  .hyst=120,           /* rpm  limiter hysteresis */
  .leanPedal=0.55,.richPedal=0.85, /* pedal range over which the mixture moves from stoichiometric to full load */
  .startAir=2.4,        /* -    idle air factor while starting */
  .plateT=0.025,       /* s    the throttle motor as two lags of this length, so full travel takes about 0.1 s */
  .airT=0.03,          /* s    lag of the idle air */
  /* cold engine: everything below fades out as the coolant reaches 70 degrees */
  .coldIdle=350,       /* rpm  faster idle */
  .coldAir=0.9,        /* -    more idle air */
  .coldRich=0.13,      /* -    richer, because cold walls keep back fuel */
  .coldRetard=6,       /* deg  later spark, heats the catalyst */
  .startRich=0.85,     /* -    mixture while the starter turns */
  /* limiter and launch control */
  .softBand=150,       /* rpm  the soft limiter skips more and more cycles over this range */
  .launchHyst=60,.launchRetard=25,  /* rpm, deg  a launch wants hot gas for the turbo */
  /* overrun pops: extra fuel, very late burn */
  .popTime=2.5,        /* s    how long after the throttle closes */
  .popMin=1900,        /* rpm  */
  .popAir=0.035,       /* -    throttle opening that feeds them, times the strength 1 or 2 */
  .popEvo=-8,          /* deg  half of the fuel has burned this long after the exhaust valve starts to open. 10 later for the strong setting */
  .popRich=0.88,.popHit=0.45,  /* -  mixture, and the share of cycles that get fuel at all. The rest sends plain air: together that is an explosive mixture */
  /* anti-lag: the throttle stays ajar and the fuel burns in the manifold, so the turbo keeps spinning */
  .alMin=2500,.alAir=0.28,.alBoost=0.15,.alEvo=-6,.alRich=0.92,  /* rpm, -, bar that is enough, deg as above, - */
  .lamT=0.12,          /* s    lag of the lambda sensor */
  /* lambda control: a sensor that only knows rich or lean, so the mixture swings around the target */
  .trimRate=0.03,      /* 1/s  */
  .trimStep=0.018,     /* -    jump when the sensor changes sides */
  .trimMax=0.2,        /* -    */
  .trimHot=420,        /* K    exhaust metal that keeps the sensor warm enough */
  /* knock control, per cylinder */
  .knockStep=2.0,      /* deg  later after each knock, spec: 1 to 3 */
  .knockBack=0.6,      /* deg/s  way back */
  .knockMax=16,        /* deg  */
  /* fuel film on the walls of the intake ports, port injection only [T] */
  .wetX=0.25,.wetXcold=0.35,      /* -  share of the fuel that sticks, plus this much when cold */
  .wetTau=0.25,.wetTauCold=1.0,   /* s  time to evaporate, plus this much when cold */
  .wetComp=0.7,        /* -    how well the control unit makes up for it. The rest is the short stumble of a quick throttle */
};
void ecu_init(Ecu*u,const Cfg*c){__builtin_memset(u,0,sizeof*u);u->afr=c->AFR;u->idleI=c->diesel?0.12:1.0;u->trim=u->lamS=1;}

void ecu_step(Ecu*u,const Cfg*c,Controls*k,double w,double dt){
  double rpm=w*30/PI,x=clampd(k->pedal,0,1);
  u->rpmFast+=dt/(dt+0.008)*(rpm-u->rpmFast);u->rpmSlow+=dt/(dt+0.05)*(rpm-u->rpmSlow);
  u->accel+=dt/(dt+0.03)*((rpm-u->rpmSlow)/0.05-u->accel);      /* rpm/s */
  if(!k->managed){u->fuel=u->spark=k->ignition;u->area=ECU.refBypass+(1-ECU.refBypass)*x;u->load=clampd(x,.05,1);u->afr=c->AFR;u->dca50=0;u->trim=1;u->share=0;u->late=u->alag=u->closed=0;return;}
  const double idle=c->idle+ECU.coldIdle*u->cold;
  /* the plate cannot jump. If it did, the sudden inflow would be heard as a click */
  u->plate0+=dt/(dt+ECU.plateT)*(x-u->plate0);u->plate+=dt/(dt+ECU.plateT)*(u->plate0-u->plate);x=u->plate;
  /* synchronisation: forget the position when the crank stands still */
  if(w<1){u->syncDeg=0;u->synced=0;}else{u->syncDeg+=w/DEG*dt;if(u->syncDeg>ECU.syncDeg)u->synced=1;}
  if(!k->ignition)u->autoStart=0;
  if(u->autoStart&&u->rpmFast>c->idle*0.62)u->autoStart=0;      /* the engine runs, release the starter */
  k->starter=u->autoStart;
  /* limiter and overrun cut */
  const int turbo=c->nstage>0&&c->st[0].kind==ST_TURBO&&!k->fixedBoost,run=k->ignition&&u->synced,launch=k->launch>0&&x>0.5&&(k->mode==MODE_FREE||(k->mode==MODE_CAR&&k->hold))&&!c->diesel;
  double lim=launch?dmin(c->limiter,k->launch):c->limiter;int kind=c->diesel?LIM_FUEL:launch?LIM_SPARK:k->limiter?k->limiter:c->spark?LIM_SPARK:LIM_FUEL;
  if(rpm>lim)u->cut=1;else if(rpm<lim-(launch?ECU.launchHyst:ECU.hyst))u->cut=0;
  u->share=kind==LIM_SOFT?clampd((u->rpmFast-lim+ECU.softBand)/ECU.softBand,0,1):0;if(kind==LIM_SOFT)u->cut=rpm>lim+30;
  double on=dmax(ECU.dfcoOn,idle+700),off=dmax(ECU.dfcoOff,idle+300);
  if(x<0.01&&u->rpmSlow>on&&(k->mode==MODE_FREE||k->mode==MODE_CAR)&&c->kind!=KIND_TWO)u->dfco=1;else if(x>=0.01||u->rpmSlow<off)u->dfco=0;
  /* off the throttle: pops for a moment after a pull, or anti-lag as long as the revs last */
  if(x>0.3)u->popT=ECU.popTime;else if(x<0.02)u->popT=dmax(0,u->popT-dt);
  u->alag=run&&k->antilag&&turbo&&x<0.25&&u->rpmSlow>ECU.alMin;
  u->late=run&&!u->alag&&k->pops>0&&!c->diesel&&x<0.02&&u->popT>0&&u->rpmSlow>dmax(ECU.popMin,c->idle+900);
  if(u->alag||u->late)u->dfco=0;
  u->fuel=run&&!u->dfco&&!(u->cut&&kind!=LIM_SPARK);u->spark=run&&!(u->cut&&kind==LIM_SPARK);
  /* idle control: slow integral on air (petrol) or fuel (diesel), fast correction through timing */
  double err=idle-u->rpmSlow;int idling=run&&x<0.02&&!u->dfco&&!u->late&&!u->alag&&u->rpmSlow<idle+900;
  if(c->diesel){
    if(idling)u->idleI=clampd(u->idleI+2.5e-4*err*dt,0.02,0.5);
    double gov=run?clampd(u->idleI+4e-4*err,0,0.6):0;
    double lim=clampd((c->limiter-u->rpmFast)/150,0,1);        /* a diesel governor fades the fuel out */
    u->load=dmax(gov*(u->rpmSlow<idle+600),x)*lim;if(k->starter)u->load=dmax(u->load,0.45);
    u->area=1;u->afr=c->AFR;u->dca50=0;
  }else{
    double Vt=c->Veq,ff=(c->kind==KIND_ROTARY?ECU.idleRotary:c->kind==KIND_TWO?ECU.idleTwo:1)*ECU.idleAir*Vt*c->idle/(c->Dthr*c->Dthr),rel=(idle-u->rpmSlow)/idle;
    if(idling&&(m_abs(rel)<0.25||m_abs(u->accel)<ECU.calm))u->idleI=clampd(u->idleI+ECU.ki*rel*dt,ECU.airMin,ECU.airMax);
    if(k->starter)u->first=1;else u->first-=u->first*dt/ECU.firstT;
    double soon=rel-(rel<0.25?dmin(0,u->accel)*ECU.ahead/idle:0),add=u->idleI*(1+(run?clampd(ECU.kp*(soon>0?soon:rel),-0.4,0.8)+ECU.firstAir*u->first:0));
    if(rel<0)add+=ECU.dashpot*clampd(-rel-0.05,0,1);
    add*=1+ECU.coldAir*u->cold;if(k->starter)add=dmax(add,ECU.startAir*(1+0.4*u->cold));
    u->air+=dt/(dt+ECU.airT)*(add*ff-u->air);
    double al=ECU.closedDeg+x*(90-ECU.closedDeg),plate=1-m_cos(al*DEG)/m_cos(ECU.closedDeg*DEG);  /* butterfly law */
    u->area=clampd(dmin(ECU.bypass,0.75*ff)+u->air+plate+(u->late?ECU.popAir*k->pops:0)+(u->alag?ECU.alAir*clampd(1-(u->boost-ECU.alBoost)*5,0.15,1):0),0,1);   /* a throttle body is made so that it leaks less than the engine needs at idle */
    u->load=1;
    double t=clampd((x-ECU.leanPedal)/(ECU.richPedal-ECU.leanPedal),0,1);u->afr=c->AFRstoich+(c->AFR-c->AFRstoich)*t;
    /* lambda control at part load. Everything richer on purpose runs without it */
    u->closed=run&&c->kind!=KIND_TWO&&!u->dfco&&!u->late&&!u->alag&&t<=0&&u->cold<0.6&&u->Tm>ECU.trimHot&&!k->starter;
    if(u->closed){if(u->lamS>1.003)u->lean=1;else if(u->lamS<0.997)u->lean=-1;double lean=u->lean;u->trimI=clampd(u->trimI+ECU.trimRate*lean*dt,-ECU.trimMax,ECU.trimMax);u->trim=1+u->trimI+ECU.trimStep*lean;}else u->trim=1+u->trimI;
    double rich=1-ECU.coldRich*u->cold;if(k->starter)rich*=ECU.startRich;if(u->late)rich=ECU.popRich;if(u->alag)rich=ECU.alRich;u->afr=dmin(u->afr,c->AFRstoich*rich);
    double tgt=idling&&c->kind!=KIND_TWO?c->turn*clampd(ECU.retard+ECU.coldRetard*u->cold+ECU.kspark*(u->rpmFast-idle)+ECU.dspark*u->accel,-3,38):0;
    const double evo=180-c->cam[0].evo-c->ca50;if(u->late)tgt=evo+ECU.popEvo+10*(k->pops-1);if(u->alag)tgt=evo+ECU.alEvo;if(launch&&u->rpmFast>lim-400)tgt=ECU.launchRetard;
    u->dca50+=dt/(dt+0.02)*(tgt-u->dca50);
  }
}
