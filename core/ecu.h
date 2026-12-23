/* ecu.h - engine control: synchronisation, throttle, idle, limiter, overrun cut, mixture, knock, cold engine, launch, anti-lag, pops. Spec 4.2, 4.3, 4.5. */
#ifndef ECU_H
#define ECU_H
#include "config.h"
enum{MODE_FREE=0,MODE_DYNO=1,MODE_FIXED=2,MODE_CAR=3};
enum{LIM_PRESET=0,LIM_FUEL=1,LIM_SPARK=2,LIM_SOFT=3};
enum{KNOCK_OFF=0,KNOCK_FREE=1,KNOCK_GUARD=2};                  /* no knock at all like the reference engine; knock without protection; with knock control */
typedef struct{int ignition,starter,mode,variation,managed,fixedBoost,quick;double pedal,target;
  int gear,autoShift,hold;double brake,slope;int flap;                   /* in the car: gear asked for (0 neutral), 1 = shifts by itself, hold = stands with the brake on (set by the car), brake 0..1, slope as rise over run; flap = exhaust valve: 0 by itself, 1 open, 2 shut */
  int knock,limiter,pops,antilag,noPilot;double advance,launch,warmRate;   /* advance = extra ignition advance deg; launch = rpm to hold at full pedal, 0 = off; warmRate = coolant and oil change this many times faster, 0 = all temperatures stand still, for measurements */
}Controls;
/* managed = 0 gives the bare reference engine: fixed mixture and timing, no idle control, no limiter.
 * fixedBoost = 1 sets the boost like engine_ref.c, with no turbo shaft. quick = 1 gives light turbo rotors: the same steady state, sooner */
typedef struct{
  double plate0,plate,air;                                      /* throttle plate on its way to the pedal position, 0..1, and idle air */
  double rpmFast,rpmSlow,accel,idleI,dca50,afr,area,load,syncDeg;    /* area = throttle area fraction, load = diesel fuel fraction, dca50 = timing change deg */
  double first;double cold,Tm,boost;                                             /* set by the engine: 0 warm .. 1 cold, exhaust metal K */
  double trimI,trim,lamS,share,popT;                           /* mixture correction by the lambda sensor (1 = none), what the sensor shows, share of cycles cut by the soft limiter, time left for pops s */
  int late,alag,closed,lean;                                      /* late burn for pops, anti-lag at work, lambda control at work */
  int fuel,spark,cut,dfco,synced,autoStart;
}Ecu;
typedef struct{double closedDeg,bypass,refBypass,idleAir,idleRotary,idleTwo,airMin,airMax,kp,ki,calm,dashpot,ahead,firstAir,firstT,kspark,dspark,retard,syncDeg,dfcoOn,dfcoOff,hyst,leanPedal,richPedal,startAir,plateT,airT;
  double coldIdle,coldAir,coldRich,coldRetard,startRich,softBand,launchHyst,launchRetard,popTime,popMin,popAir,popEvo,popRich,popHit,alMin,alAir,alBoost,alEvo,alRich,lamT,trimRate,trimStep,trimMax,trimHot;
  double knockStep,knockBack,knockMax,wetX,wetXcold,wetTau,wetTauCold,wetComp;}EcuCfg;
extern const EcuCfg ECU;
void ecu_init(Ecu*u,const Cfg*c);
void ecu_step(Ecu*u,const Cfg*c,Controls*k,double w,double dt);
#endif
