#include "ecu.h"
const EcuCfg ECU={
  .closedDeg=6,        /* deg  plate angle when closed */
  .bypass=0.001,       /* -    leakage past the closed plate as a share of full throttle area */
  .refBypass=0.004,    /* -    closed-throttle area of the bare reference engine */
  .idleAir=4.6e-6,     /* s-ish  idle air area share = idleAir * displacement[m3] * idle rpm / throttle bore^2: first guess for any engine */
  .airMin=0.4,.airMax=3.5, /* -  range of the learned factor on that first guess */
  .kp=0.8,             /* -    idle air, proportional: share of idle air per share of speed error */
  .ki=0.25,            /* 1/s  idle air, integral */
  .calm=80,            /* rpm/s  far from the idle speed the integral only learns while the speed is steady, not while the engine falls or flares */
  .dashpot=0.9,        /* -    extra idle air while the engine falls back to idle, so the plenum is not empty when it arrives */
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
};
void ecu_init(Ecu*u,const Cfg*c){__builtin_memset(u,0,sizeof*u);u->afr=c->AFR;u->idleI=c->diesel?0.12:1.0;}

void ecu_step(Ecu*u,const Cfg*c,Controls*k,double w,double dt){
  double rpm=w*30/PI,x=clampd(k->pedal,0,1);
  u->rpmFast+=dt/(dt+0.008)*(rpm-u->rpmFast);u->rpmSlow+=dt/(dt+0.05)*(rpm-u->rpmSlow);
  u->accel+=dt/(dt+0.03)*((rpm-u->rpmSlow)/0.05-u->accel);      /* rpm/s */
  if(!k->managed){u->fuel=u->spark=k->ignition;u->area=ECU.refBypass+(1-ECU.refBypass)*x;u->load=clampd(x,.05,1);u->afr=c->AFR;u->dca50=0;return;}
  /* the plate cannot jump. If it did, the sudden inflow would be heard as a click */
  u->plate0+=dt/(dt+ECU.plateT)*(x-u->plate0);u->plate+=dt/(dt+ECU.plateT)*(u->plate0-u->plate);x=u->plate;
  /* synchronisation: forget the position when the crank stands still */
  if(w<1){u->syncDeg=0;u->synced=0;}else{u->syncDeg+=w/DEG*dt;if(u->syncDeg>ECU.syncDeg)u->synced=1;}
  if(!k->ignition)u->autoStart=0;
  if(u->autoStart&&u->rpmFast>c->idle*0.62)u->autoStart=0;      /* the engine runs, release the starter */
  k->starter=u->autoStart;
  /* limiter and overrun cut */
  if(rpm>c->limiter)u->cut=1;else if(rpm<c->limiter-ECU.hyst)u->cut=0;
  double on=dmax(ECU.dfcoOn,c->idle+700),off=dmax(ECU.dfcoOff,c->idle+300);
  if(x<0.01&&u->rpmSlow>on&&k->mode==MODE_FREE)u->dfco=1;else if(x>=0.01||u->rpmSlow<off)u->dfco=0;
  int run=k->ignition&&u->synced;
  u->fuel=run&&!u->dfco&&!(u->cut&&!c->spark);u->spark=run&&!(u->cut&&c->spark);
  /* idle control: slow integral on air (petrol) or fuel (diesel), fast correction through timing */
  double err=c->idle-u->rpmSlow;int idling=run&&x<0.02&&!u->dfco&&u->rpmSlow<c->idle+900;
  if(c->diesel){
    if(idling)u->idleI=clampd(u->idleI+2.5e-4*err*dt,0.02,0.5);
    double gov=run?clampd(u->idleI+4e-4*err,0,0.6):0;
    double lim=clampd((c->limiter-u->rpmFast)/150,0,1);        /* a diesel governor fades the fuel out */
    u->load=dmax(gov*(u->rpmSlow<c->idle+600),x)*lim;if(k->starter)u->load=dmax(u->load,0.45);
    u->area=1;u->afr=c->AFR;u->dca50=0;
  }else{
    double Vt=PI/4*c->B*c->B*c->S*c->ncyl,ff=ECU.idleAir*Vt*c->idle/(c->Dthr*c->Dthr),rel=(c->idle-u->rpmSlow)/c->idle;
    if(idling&&(m_abs(rel)<0.25||m_abs(u->accel)<ECU.calm))u->idleI=clampd(u->idleI+ECU.ki*rel*dt,ECU.airMin,ECU.airMax);
    double add=u->idleI*(1+(run?clampd(ECU.kp*rel,-0.4,0.8):0));
    if(rel<0)add+=ECU.dashpot*clampd(-rel-0.05,0,1);
    if(k->starter)add=dmax(add,ECU.startAir);
    u->air+=dt/(dt+ECU.airT)*(add*ff-u->air);
    double al=ECU.closedDeg+x*(90-ECU.closedDeg),plate=1-m_cos(al*DEG)/m_cos(ECU.closedDeg*DEG);  /* butterfly law */
    u->area=clampd(dmin(ECU.bypass,0.75*ff)+u->air+plate,0,1);   /* a throttle body is made so that it leaks less than the engine needs at idle */
    u->load=1;
    double t=clampd((x-ECU.leanPedal)/(ECU.richPedal-ECU.leanPedal),0,1);u->afr=c->AFRstoich+(c->AFR-c->AFRstoich)*t;
    double tgt=idling?clampd(ECU.retard+ECU.kspark*(u->rpmFast-c->idle)+ECU.dspark*u->accel,-3,38):0;
    u->dca50+=dt/(dt+0.02)*(tgt-u->dca50);
  }
}
