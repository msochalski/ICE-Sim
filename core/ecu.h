/* ecu.h - engine control: synchronisation, throttle, idle, limiter, overrun cut, mixture. Spec 4.2, 4.3, 4.5. */
#ifndef ECU_H
#define ECU_H
#include "config.h"
enum{MODE_FREE=0,MODE_DYNO=1,MODE_FIXED=2};
typedef struct{int ignition,starter,mode,variation,managed,fixedBoost,quick;double pedal,target;}Controls;
/* managed = 0 gives the bare reference engine: fixed mixture and timing, no idle control, no limiter.
 * fixedBoost = 1 sets the boost like engine_ref.c, with no turbo shaft. quick = 1 gives light turbo rotors: the same steady state, sooner */
typedef struct{
  double plate0,plate,air;                                      /* throttle plate on its way to the pedal position, 0..1, and idle air */
  double rpmFast,rpmSlow,accel,idleI,dca50,afr,area,load,syncDeg;    /* area = throttle area fraction, load = diesel fuel fraction, dca50 = timing change deg */
  int fuel,spark,cut,dfco,synced,autoStart;
}Ecu;
typedef struct{double closedDeg,bypass,refBypass,idleAir,airMin,airMax,kp,ki,calm,dashpot,kspark,dspark,retard,syncDeg,dfcoOn,dfcoOff,hyst,leanPedal,richPedal,startAir,plateT,airT;}EcuCfg;
extern const EcuCfg ECU;
void ecu_init(Ecu*u,const Cfg*c);
void ecu_step(Ecu*u,const Cfg*c,Controls*k,double w,double dt);
#endif
