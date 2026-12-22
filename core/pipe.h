/* pipe.h - 1D compressible flow in every pipe, plus 0D volumes. Spec 3.6.
 * All pipes sit one after another in the same arrays with one unused gap cell between them,
 * so a single SIMD loop updates every cell, whatever the pipe lengths are. */
#ifndef PIPE_H
#define PIPE_H
#include "m.h"
#define MAXCELL 2048
#define MAXPIPE 48
#define PIPE_FRICTION 0.03    /* -  Darcy friction factor [T] */
#define PIPE_VISCOUS  13.0    /* m/s  small waves lose energy in the boundary layer as if the gas moved at this speed: (2/D)*sqrt(pi*f*nu) at 50 Hz */
#define PIPE_HEAT     1.5     /* -  wall heat transfer relative to the Reynolds analogy [T] */
#define ENTRY_LOSS_K  1.3     /* -  1 + entry loss coefficient for flow into a pipe end */
#define END_CORR      0.6     /* -  open end correction in radii */

typedef struct{int s,n;double L,D,A,dx,g;double f[2][5];}Pipe;   /* s = first cell, n = cells, f = boundary fluxes left/right */
typedef struct{
  int np,nc;double dt;Pipe p[MAXPIPE];
  real r[MAXCELL],m[MAXCELL],E[MAXCELL],Y[MAXCELL],X[MAXCELL];          /* conserved: rho, rho*u, energy, rho*burned, rho*unburned fuel */
  real g[MAXCELL],k[MAXCELL],on[MAXCELL];                      /* gamma, dt/dx (0 in gap cells), 1 inside a pipe / 0 at its end cells */
  real kf[MAXCELL],kh[MAXCELL],Tw[MAXCELL];                    /* friction, heat and wall temperature constants */
  real W[5][MAXCELL],L[4][MAXCELL],R[4][MAXCELL],F[5][MAXCELL+1];
int hasX;   /* hasX: there is unburned fuel somewhere */ }PipeNet;

void net_init(PipeNet*N,double dt);
int  net_add(PipeNet*N,double L,double D,double dxTarget,double g,double Tw,double T0,double y);
void net_step(PipeNet*N);
INL void pipe_prim(const PipeNet*N,int i,double*w){double r=N->r[i],u=N->m[i]/r;w[0]=r;w[1]=u;
  w[2]=dmax(500,(N->g[i]-1)*(N->E[i]-0.5*r*u*u));w[3]=N->Y[i]/r;}
/* end: 0 = left, 1 = right */
INL int end_cell(const Pipe*p,int end){return end?p->s+p->n-1:p->s;}
/* Characteristic boundary to a reservoir at rest. Reflects waves the way a real pipe end does. Returns the gas speed out of the pipe [m/s]. */
double pipe_reservoir(PipeNet*N,int ip,int end,double p0,double T0,double y0);
/* Boundary with a prescribed mass flux jf [kg/s/m2, positive to the right], temperature and composition. Unburned fuel in it: set f[end][4] afterwards */
void pipe_massflow(PipeNet*N,int ip,int end,double jf,double T,double y);
double net_mass(const PipeNet*N);

typedef struct{double V,g,m,E,Y,X,dm,dE,dY,dX;}Vol;                 /* 0D volume at rest */
void vol_init(Vol*v,double V,double g,double T,double y,double p);
INL double vol_p(const Vol*v){return (v->g-1)*v->E/v->V;}
INL double vol_T(const Vol*v){return (v->g-1)*v->E/(v->m*RG);}
void vol_step(Vol*v,double dt);
void pipe_volume(PipeNet*N,int ip,int end,Vol*v);
#endif
