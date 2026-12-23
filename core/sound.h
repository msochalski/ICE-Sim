/* sound.h - turns the physics state into separate sound layers, in pascal at 1 m. Spec 7. */
#ifndef SOUND_H
#define SOUND_H
#include "engine.h"
enum{LAY_EXH0,LAY_EXH1,LAY_INTAKE,LAY_MECH,LAY_COMB,LAY_TURBO,NLAY};
typedef struct{double a1,a2,b,y1,y2;}Reso;                     /* one ringing mode */
#define NSHELL 8
#define NVALVE 4
#define NINJ   3
#define NSLAP  3
#define NBLOCK 6
#define WARP 1024
typedef struct{
  double fs;int primed;Rng rng;
  double rho[MAXOUT],aOut[MAXOUT],nz1[MAXOUT],nz2[MAXOUT],adv[MAXOUT],mean[MAXOUT],wp[MAXOUT],pv[MAXOUT],pd[MAXOUT],sm[MAXOUT][2];
  double buf[MAXOUT][WARP];int wi;Reso shell[MAXOUT][NSHELL];int outVol[MAXOUT],mid[MAXOUT];double round[MAXOUT];            /* last muffler volume and the first pipe after the collector, per outlet */
  double q[MAXOUT];
  double mi,inz,ilp;
  double pend[4][4];                                           /* impulses waiting for the next samples: valve, injector, slap */
  Reso valve[NVALVE],inj[NINJ],slap[NSLAP],block[NBLOCK];
  double pc[MAXCYL],dp[MAXCYL],reedX[MAXCYL],chn,stLevel,env;
  double tn1[MAXSTAGE],tn2[MAXSTAGE],torn[MAXSTAGE],whine[MAXSTAGE],mouth,mouthLp,rv1,rv2,ventF;int airOn;   /* turbos and superchargers */
}Sound;
void sound_tune(int i,double v);                               /* change one constant of the table in sound.c, for the tuning tools */
double sound_tuned(int i);
void sound_init(Sound*s,const Engine*e);
void sound_step(Sound*s,const Engine*e,double*out);            /* call once after every engine_step, out[NLAY] */
#endif
