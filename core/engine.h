/* engine.h - one engine: crank, cylinders, pipes, volumes, ECU. engine_step advances everything by dt. */
#ifndef ENGINE_H
#define ENGINE_H
#include "config.h"
#include "crank.h"
#include "pipe.h"
#include "ecu.h"
#include "turbo.h"
#include "heat.h"
#include "combustion.h"
#include "vehicle.h"
typedef struct{
  double m,E,Y,T,V,p,th,dV;                                    /* mass, energy, burned mass, temperature, volume, pressure, local angle 0..720 (0 = firing TDC) */
  double mf,air,xb,th0,dur,afr;                                /* this cycle's fuel, trapped air, burned fraction, burn start and length */
  double pr,Vr,Tr;                                             /* state at intake closing */
  double pmax,pmaxLast,resid;int cam,burn;
  double F,film,est,lam;int out;                               /* unburned fuel in the cylinder kg, fuel film in the port kg, intake pressure Pa and then the expected air kg, real lambda of this cycle; out = the exhaust valve has opened */
  double lp0,Tu0,kn,knLast,ret,ring,ringV,ringA,ringB;int knock;   /* knock: state at intake closing, integral, its last result, timing taken back deg, ringing pressure Pa; knock = 1 since it happened */
  double hWall,pWall;                                          /* wall heat coefficient W/m2K when it was last worked out, 1/pressure then */
  double liftI,liftE,flowI,flowE;                              /* for sound, graphics and tests */
  double mp,inj,wait,prem,late;int lit;                        /* diesel: pilot kg, injected so far kg, ignition delay integral, prepared fuel kg, start of the pilot deg */
  double lk[4];                                                /* rotary: mass, energy, burned gas and fuel that arrive past the apex seals, per second */
}Cyl;
/* two-stroke: the crankcase under the piston, a pump. x = reed opening 0..1, v its speed, flowR = flow through it kg/s */
typedef struct{double m,E,Y,F,V,V0,p,T,x,v,flowR,hEx,hLow,hTr,valve,del,sum;}Case;   /* h = piston travel at which a port opens, valve = exhaust valve 0 low .. 1 high, del = fresh gas pumped over per turn */
/* running totals since engine_init (or since the caller cleared them) */
typedef struct{double t,deg,W,Wpump,air,fuel,Q,Tex,mex,pmax,massIn,massOut,massFuel,Wfric,comp,Wsc,knockSum,lam;long npmax,nknock,nmiss,nlam;}Totals;
typedef struct{double rpm,torque,power,imep,pmep,fmep,bmep,ve,pmax,texh,bsfc,bte,heat,map,fuelRate,resid,afr,drive,knock;}Stats;
typedef struct{
  Cfg c;Controls k;Ecu u;Geo g;double fs,dt;
  int nc,np;PipeNet N;int nend;VolEnd vend[2*MAXPIPE];         /* pipe ends at volumes */
  Vol v[MAXVOL];Cyl cy[MAXCYL];Case cs[MAXCYL];double pf[MAXCYL][7];            /* v[0] is the intake plenum, v[1..] the exhaust volumes */
  double th,dth,w,Je,Tgas,Tload,Tstart,dynoI,B02;              /* crank angle deg, step deg, speed rad/s */
  Air a;double boost,psrc;                                     /* boost = gauge pressure in front of the throttle, or in the plenum behind a supercharger [bar] */
  double mdotIn,mdotOut[MAXOUT],jet[MAXOUT],velOut[MAXOUT],aOut[MAXOUT];    /* throttle and outlet mass flow kg/s, outlet momentum flow N, outlet gas speed m/s, area of the main tailpipe m2 */
  Car car;double neck[MAXNECK],flap;int tap[MAXTAP];int flapOn;                /* gas flow into the side resonators kg/s; exhaust valve 0 shut to 1 open */
  Heat h;double fmep,skip,knScale,sev;Rng rng;Totals tot,last;   /* skip = memory of the soft limiter, sev = strength of the latest knock 0..1, fades */
  Stats s;long steps;int each;                                 /* steps between two looks at the knock integral and the wall heat, about 0.08 ms. A power of two */
  int noHeat,noValves,noBurn;                                  /* test switches */
}Engine;
void engine_init(Engine*e,const Cfg*c,double fs,double dx);
void engine_step(Engine*e);
double port_area(const Cfg*c,double th,double rpm,int exhaust,double*open);   /* rotary.c: effective area m2, share of the ports that is open */
void apex_leak(Engine*e);
double port_two(const Engine*e,double th,int exhaust);void case_init(Engine*e,int i);                                /* twostroke.c */
void cylinder_two(Engine*e,int i,double dth,double dt);
void air_step(Engine*e,double throttleArea,double demand);        /* turbo.c */
void turbine_step(Engine*e,const OrificeCfg*o,Vol*a,Vol*b);
void air_finish(Engine*e);
void after_cylinder(Engine*e,Cyl*y);                           /* heat.c */
void after_exhaust(Engine*e);
void heat_set(Engine*e,double Tcool,double Tmetal);
void heat_walls(Engine*e);
void heat_step(Engine*e);
double cold_friction(double Toil);
void engine_fuel(Engine*e);                                    /* after a change of octane */
void engine_carry(Engine*e,const Cfg*c0,const Vol*pl,const Air*a);   /* after engine_init: goes on with the pressures of the engine that ran before */
void air_prime(Engine*e);                                      /* start near the wanted boost: filled charge volumes, spinning turbos */
void engine_stats(const Engine*e,const Totals*a,const Totals*b,Stats*s);   /* averages between two snapshots of the totals */
double engine_mass(const Engine*e);
INL double engine_rpm(const Engine*e){return e->w*30/PI;}
/* true when the angle x (0..720) lies in the step just taken; frac = position inside the step 0..1 */
INL int crossed(double th0,double dth,double x,double*frac){if(dth<=0)return 0;double d=wrap720(x-th0);if(d>0&&d<=dth){*frac=d/dth;return 1;}return 0;}
#endif
