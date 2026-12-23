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
#define MAXCH   2             /* volumes between the air filter and the plenum: charge pipes and intercooler */
#define MAXSTAGE 3            /* compressors of any kind */
#define CFG_MAGIC   1129466181.0
#define CFG_VERSION 7.0
#define MAXNECK 2             /* side resonators */
#define MAXTAP  2             /* places in the middle of an exhaust pipe where parts hang on its side. They count as volumes after the real ones */
#define MAXPORT 8            /* ports of a rotary engine */
#define MAXGEAR 12
#define MAXSEC  8             /* cones and tubes of one expansion chamber */

typedef struct{double ivo,ivc,evo,evc,Li,Le;}CamCfg;           /* ivo BTDC, ivc ABDC, evo BBDC, evc ATDC, seat to seat [deg]; lifts [m] */
enum{END_VOLUME=0,END_OUTLET=1,END_CLOSED=2};
enum{KIND_FOUR=0,KIND_ROTARY=1,KIND_TWO=2};
/* A port of a rotary engine: opens and closes at a chamber angle [deg, 0 = firing TDC, 720 per cycle], effective area fully open [m2], angle it needs to open, and the engine speed
 * above which its valve lets gas through (0 = always) */
typedef struct{int exhaust;double open,close,area,ramp,onRpm;}PortCfg;
/* cell = cell size relative to the engine's, wool = damping of an absorptive muffler m2/s, valve = 1: the exhaust valve sits at its left end */
typedef struct{int from,fromIx,to,toIx;double L,D,g,Tw,T0,y0,cell,wool;int valve;}ExPipeCfg;
typedef struct{int a,b;double A,L;}NeckCfg;                    /* a side resonator: exhaust volume b hangs on volume a by a short neck, area m2 and length m with end corrections */
typedef struct{double V,g,T0,y0;}VolCfg;
/* A turbine between exhaust volumes a and b. CdA and Tratio are only for the bench with fixed boost, where turbine and open wastegate are one
 * nozzle. area = the turbine as a nozzle, areaMin = with closed vanes (equal to area without vanes), gate = fully open wastegate [m2, Cd included] */
typedef struct{int a,b;double CdA,Tratio;int stage;double area,areaMin,gate;}OrificeCfg;
enum{NODE_AIR=-1,NODE_PLENUM=0};                               /* places on the intake side. 1, 2 = charge volumes */
enum{ST_TURBO,ST_CENTRIFUGAL,ST_ROOTS,ST_SCREW};
typedef struct{
  int kind,from,to;                                            /* moves air from one place to the other */
  double J,etaC;                                               /* rotor inertia kg m2, best compressor efficiency */
  double rc,ductA,ductL;                                       /* turbo and centrifugal: impeller radius m, duct area m2 and length m (the air in it has inertia) */
  double icEps,icLoss;                                         /* intercooler: effectiveness, pressure loss Pa per (kg/s)^2 */
  double rt,etaT;                                              /* turbo: turbine radius m, best turbine efficiency */
  double ratio,Vs,lobes,leak,bypass;                           /* driven by the crank: speed ratio, displacement m3 per rotor turn, lobes, leak area m2, bypass valve area m2 */
  double motor,onRpm,offRpm;                                   /* electric assist W; engine speeds between which the stage works, 0 = no limit */
}StageCfg;
enum{RV_NONE,RV_RECIRC,RV_VENT};                               /* relief valve in front of the throttle */

typedef struct{
  int ncyl,diesel,kind;                                        /* rotary: every chamber counts as a cylinder, three per rotor */
  double B,S,rod,CR,pinOff;                                    /* m, m, m, -, m */
  double fire[MAXCYL],bank[MAXCYL];int bankIx[MAXCYL],col[MAXCYL];double axial[MAXCYL];
  double Lex[MAXCYL],Dex;                                      /* header length per cylinder, diameter */
  int ni,ne;double Di,De;CamCfg cam[2];double switchRpm;       /* cam[1] is used below switchRpm (0 = single profile) */
  double Lin,Din,Vpl,Dthr,intakeGain;                          /* runner, plenum, throttle; intakeGain = share of intake noise that leaves the airbox */
  int nvol,npipe,nori,nout;VolCfg vol[MAXVOL];ExPipeCfg pipe[MAXEXP];OrificeCfg ori[MAXORI];
  int ntap,tapPipe[MAXTAP];double tapAt[MAXTAP];               /* which pipe, and where on it 0..1 */
  int nneck;NeckCfg neck[MAXNECK];double flapRpm;int hasFlap;              /* the exhaust valve opens above this speed or at much throttle */
  double boost,Tint;                                           /* highest boost, bar gauge/1; charge temperature K on the bench with fixed boost */
  int nboost;double boostRpm[MAXBOOST],boostBar[MAXBOOST];     /* full load boost over speed, straight lines between points: what the boost control aims for */
  int nch,nstage,thrFrom,thrTo;double Vch[MAXCH];StageCfg st[MAXSTAGE];
  int relief;double reliefA,reliefDp;                          /* type, area m2, opening pressure across the throttle Pa */
  double AFR,AFRstoich,LHV,Tw;                                 /* full load AFR, J/kg, cylinder wall K */
  double octane,latent,holdOut;                                /* RON; J/kg needed to evaporate the fuel; how much longer than the knock formula says the end gas of this engine holds out */
  int nlater;double laterRpm[MAXBOOST],laterDeg[MAXBOOST];     /* base ignition map: this much later at full load, so the recommended fuel does not knock */
  double ca50,dur0,durN,var;                                   /* deg ATDC (diesel: start of combustion), deg, deg per 1000 rpm, variation scale */
  double fm,J,mrec;                                            /* friction scale, kg m2, reciprocating mass per cylinder kg */
  double idle,redline,limiter;int spark;                       /* rpm; limiter type 0 fuel 1 spark */
  double stT,stRpm;                                            /* starter: stall torque at the crank Nm, no-load crank rpm */
  int di;double ringTeeth,chainTeeth;
  double leak;                                                 /* m2, ring gap flow area to the crankcase */
  double heatK,burnEff;                                        /* wall heat and burned share of the fuel relative to a piston engine */
  double ecc,rotR,rotW,apexLeak;int nport;PortCfg port[MAXPORT];   /* rotary: eccentricity, rotor centre to tip, width [m], gap at one apex seal [m2] */
  /* two-stroke: ports open this long after TDC [deg], width along the bore wall [m] with flow losses included. exOpenLow = exhaust valve lowered, used below switchRpm */
  double exOpen,exOpenLow,exWidth,trOpen,trWidth,caseCR,reedArea,reedHz,reedDp,scav;   /* crankcase compression, reed area m2, petal frequency Hz, pressure that opens it fully Pa, 1 = perfect mixing while scavenging */
  int nsec;double secL[MAXSEC],secD0[MAXSEC],secD1[MAXSEC],headerCell;    /* header made of cones [m], and its cell size relative to the engine's */
  /* diesel with injection model: time to inject the full load quantity s (0 = fixed burn curve), pilot quantity kg and lead s, start of the main injection deg after TDC, earlier by deg per 1000 rpm, mixing time s */
  double injTime,pilot,pilotLead,soi,soiRpm,mixTime;
  /* the car: kg with driver, drag area m2, rolling resistance, wheel radius m, share of the torque that reaches the wheels, highest acceleration the tyres allow g, ratios from crank to wheel; time without drive while the gear changes s, 0 = none */
  double mass,CdA,crr,wheelR,driveEff,grip,final,shift;int ngear;double gear[MAXGEAR];
  /* worked out from the above */
  int ngrp,grp[MAXCYL];                                        /* cylinders that share one intake runner and header: the three chambers of a rotor */
  double injRate;                                              /* kg/s through one injector */
  double turn,cycDeg,cycRev,Veq;                               /* chamber degrees per crank degree, chamber degrees and crank turns per cycle, displacement as a four-stroke would need it m3 */
  double endCorr;                                              /* open end correction in radii */
}Cfg;
int cfg_parse(Cfg*c,const double*x,int n);                     /* returns 0 on success */
double cfg_later(const Cfg*c,double rpm);                      /* deg, from the base ignition map */
double cfg_boost(const Cfg*c,double rpm);                      /* boost from the curve [bar gauge] */
#endif
