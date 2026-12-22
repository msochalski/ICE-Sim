/* config.h - everything that describes one engine. Filled from a preset (presets/<id>.json) through
 * a flat list of numbers written by presets/flatten.ts and read here in exactly the same order. SI units, angles in degrees. */
#ifndef CONFIG_H
#define CONFIG_H
#include "m.h"
#define MAXCYL  16
#define MAXVOL  16
#define MAXEXP  16            /* exhaust pipes behind the headers */
#define MAXORI  4
#define MAXOUT  4
#define MAXBOOST 8            /* points of the full load boost curve */
#define CFG_MAGIC   1129466181.0
#define CFG_VERSION 2.0

typedef struct{double ivo,ivc,evo,evc,Li,Le;}CamCfg;           /* ivo BTDC, ivc ABDC, evo BBDC, evc ATDC, seat to seat [deg]; lifts [m] */
enum{END_VOLUME=0,END_OUTLET=1,END_CLOSED=2};
typedef struct{int from,fromIx,to,toIx;double L,D,g,Tw,T0,y0,cell;}ExPipeCfg;  /* cell = cell size relative to the engine's */
typedef struct{double V,g,T0,y0;}VolCfg;
typedef struct{int a,b;double CdA,Tratio;}OrificeCfg;          /* volume a -> volume b, Tratio = temperature drop across a turbine */

typedef struct{
  int ncyl,diesel;
  double B,S,rod,CR,pinOff;                                    /* m, m, m, -, m */
  double fire[MAXCYL],bank[MAXCYL];int bankIx[MAXCYL],col[MAXCYL];double axial[MAXCYL];
  double Lex[MAXCYL],Dex;                                      /* header length per cylinder, diameter */
  int ni,ne;double Di,De;CamCfg cam[2];double switchRpm;       /* cam[1] is used below switchRpm (0 = single profile) */
  double Lin,Din,Vpl,Dthr,intakeGain;                          /* runner, plenum, throttle; intakeGain = share of intake noise that leaves the airbox */
  int nvol,npipe,nori,nout;VolCfg vol[MAXVOL];ExPipeCfg pipe[MAXEXP];OrificeCfg ori[MAXORI];
  double boost,Tint,boostLo,boostHi;                           /* bar gauge/1, K, rpm range of the interim boost ramp (until milestone 8) */
  int nboost;double boostRpm[MAXBOOST],boostBar[MAXBOOST];     /* full load boost over speed, straight lines between points. Without points: boost with the ramp above */
  double AFR,AFRstoich,LHV,Tw;                                 /* full load AFR, J/kg, cylinder wall K */
  double ca50,dur0,durN,var;                                   /* deg ATDC (diesel: start of combustion), deg, deg per 1000 rpm, variation scale */
  double fm,J,mrec;                                            /* friction scale, kg m2, reciprocating mass per cylinder kg */
  double idle,redline,limiter;int spark;                       /* rpm; limiter type 0 fuel 1 spark */
  double stT,stRpm;                                            /* starter: stall torque at the crank Nm, no-load crank rpm */
  int di;double ringTeeth,chainTeeth;
  double leak;                                                 /* m2, ring gap flow area to the crankcase */
  double endCorr;                                              /* open end correction in radii */
}Cfg;
int cfg_parse(Cfg*c,const double*x,int n);                     /* returns 0 on success */
double cfg_boost(const Cfg*c,double rpm);                      /* boost from the curve [bar gauge] */
#endif
