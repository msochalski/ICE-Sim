/* engine.h - one engine: crank, cylinders, pipes, volumes, ECU. engine_step advances everything by dt. */
#ifndef ENGINE_H
#define ENGINE_H
#include "config.h"
#include "crank.h"
#include "pipe.h"
#include "ecu.h"
#include "turbo.h"
typedef struct{
  double m,E,Y,T,V,p,th,dV;                                    /* mass, energy, burned mass, temperature, volume, pressure, local angle 0..720 (0 = firing TDC) */
  double mf,air,xb,th0,dur,afr;                                /* this cycle's fuel, trapped air, burned fraction, burn start and length */
  double pr,Vr,Tr;                                             /* state at intake closing */
  double pmax,pmaxLast,resid;int cam,burn;
  double liftI,liftE,flowI,flowE;                              /* for sound, graphics and tests */
}Cyl;
/* running totals since engine_init (or since the caller cleared them) */
typedef struct{double t,deg,W,Wpump,air,fuel,Q,Tex,mex,pmax,massIn,massOut,massFuel,Wfric,comp,Wsc;long npmax;}Totals;
typedef struct{double rpm,torque,power,imep,pmep,fmep,bmep,ve,pmax,texh,bsfc,bte,heat,map,fuelRate,resid,afr,drive;}Stats;
typedef struct{
  Cfg c;Controls k;Ecu u;Geo g;double fs,dt;
  int nc,np;PipeNet N;Vol v[MAXVOL];Cyl cy[MAXCYL];            /* v[0] is the intake plenum, v[1..] the exhaust volumes */
  double th,dth,w,Je,Tgas,Tload,Tstart,dynoI,B02;              /* crank angle deg, step deg, speed rad/s */
  Air a;double boost,psrc;                                     /* boost = gauge pressure in front of the throttle, or in the plenum behind a supercharger [bar] */
  double mdotIn,mdotOut[MAXOUT],jet[MAXOUT],velOut[MAXOUT];    /* throttle and outlet mass flow kg/s, outlet momentum flow N, outlet gas speed m/s */
  double fmep;Rng rng;Totals tot,last;Stats s;long steps;
  int noHeat,noValves,noBurn;                                  /* test switches */
}Engine;
void engine_init(Engine*e,const Cfg*c,double fs,double dx);
void engine_step(Engine*e);
void air_step(Engine*e,double throttleArea,double demand);        /* turbo.c */
void turbine_step(Engine*e,const OrificeCfg*o,Vol*a,Vol*b);
void air_finish(Engine*e);
void air_prime(Engine*e);                                      /* start near the wanted boost: filled charge volumes, spinning turbos */
void engine_stats(const Engine*e,const Totals*a,const Totals*b,Stats*s);   /* averages between two snapshots of the totals */
double engine_mass(const Engine*e);
INL double engine_rpm(const Engine*e){return e->w*30/PI;}
/* true when the angle x (0..720) lies in the step just taken; frac = position inside the step 0..1 */
INL int crossed(double th0,double dth,double x,double*frac){if(dth<=0)return 0;double d=wrap720(x-th0);if(d>0&&d<=dth){*frac=d/dth;return 1;}return 0;}
#endif
