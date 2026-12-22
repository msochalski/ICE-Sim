/* turbo.h - compressors on the intake side: turbochargers, superchargers, their valves and the boost control. Spec 4.1. */
#ifndef TURBO_H
#define TURBO_H
#include "config.h"
#include "pipe.h"
typedef struct{
  double w,m;                                                  /* rotor speed rad/s, air flow kg/s (negative while the compressor surges) */
  double tauT,tauC,eta,pr,phi,power;                           /* turbine and compressor torque Nm, efficiency, pressure ratio, flow coefficient, compressor power W */
  double on,bypass,ang;                                        /* clutch or turbine valve 0..1, bypass valve 0..1, rotor angle in turns 0..1 */
}Stage;
typedef struct{
  Stage st[MAXSTAGE];Vol ch[MAXCH];
  double target,closed,I,pf,pd,rate;                                  /* wanted boost bar, wastegate (or vanes, or bypass) 0 open .. 1 closed, controller memory, measured boost and its rate */
  double relief,mdotRelief,jetRelief,mdotMouth;                /* relief valve 0..1, its flow kg/s and jet N, flow into the air filter kg/s */
  double gate,Tq,J;                                            /* wastegate opening 0..1, torque taken from the crank Nm, rotor inertia seen by the crank */
}Air;
void air_init(Air*a,const Cfg*c);
#endif
