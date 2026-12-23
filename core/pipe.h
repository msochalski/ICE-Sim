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

typedef struct{int s,n;double L,D,A,dx,g,Ae[2];double f[2][5];double wool,open;}Pipe;   /* s = first cell, n = cells, f = boundary fluxes left/right, Ae = area of the two ends, wool = damping m2/s, open = 0 to 1 for a valve at the left end. D and A are the size of the left end */
typedef struct{
  int np,nc;double dt;Pipe p[MAXPIPE];
  real r[MAXCELL],m[MAXCELL],E[MAXCELL],Y[MAXCELL],X[MAXCELL];          /* conserved: rho, rho*u, energy, rho*burned, rho*unburned fuel */
  real g[MAXCELL],gm[MAXCELL],gi[MAXCELL],k[MAXCELL],on[MAXCELL];   /* gamma, gamma-1, 1/(gamma-1), dt/dx (0 in gap cells), 1 inside a pipe / 0 at its end cells */
  real kf[MAXCELL],kh[MAXCELL],Tw[MAXCELL];                    /* friction, heat and wall temperature constants */
  real ca[MAXCELL],al[MAXCELL],ar[MAXCELL];int tapered;        /* cones: cell area m2, area of its left and right face relative to that. 1 and 1 in a straight pipe */
  real W[MAXCELL],V[MAXCELL],F[5][MAXCELL];                    /* work space: unburned share, pressure, fluxes at the left face of every cell */
int hasX;   /* hasX: there is unburned fuel somewhere */ }PipeNet;

void net_init(PipeNet*N,double dt);
int  net_add(PipeNet*N,double L,double D,double dxTarget,double g,double Tw,double T0,double y);
/* the same for a pipe made of cones and tubes, diameters at both ends of each piece */
int  net_add_cones(PipeNet*N,int n,const double*L,const double*D0,const double*D1,double dxTarget,double g,double Tw,double T0,double y);
void net_step(PipeNet*N);
/* Spec 7.5, absorptive muffler: extra damping that grows with the square of the frequency. Call after net_step for every pipe with wool */
void pipe_wool(PipeNet*N,int ip);
INL void pipe_prim(const PipeNet*N,int i,double*w){double r=N->r[i],u=N->m[i]/r;w[0]=r;w[1]=u;
  w[2]=dmax(500,(N->g[i]-1)*(N->E[i]-0.5*r*u*u));w[3]=N->Y[i]/r;}
/* end: 0 = left, 1 = right */
INL int end_cell(const Pipe*p,int end){return end?p->s+p->n-1:p->s;}
/* Boundary where several openings share a pipe end: fluxes per m2 of mass, energy, burned gas and unburned fuel, positive to the right */
void pipe_port(PipeNet*N,int ip,int end,double jf,double je,double jy,double jx);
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
/* A cell in the middle of a pipe seen as a small volume, so that something can hang on its side: tap_read before the boundaries, tap_write after them */
void tap_read(const PipeNet*N,int ip,int cell,Vol*v);
void tap_write(PipeNet*N,int ip,int cell,Vol*v);
/* The neck between volume a and the closed volume b of a side resonator. f = gas flow in it kg/s, kept by the caller */
void neck_step(Vol*a,Vol*b,double A,double L,double*flow,double dt);
/* All pipe ends that open into a volume, four at a time. A pipe end is fed by the volume or feeds it */
typedef struct{short pipe,end,vol;}VolEnd;
void pipe_volumes(PipeNet*N,int n,const VolEnd*q,Vol*v);
#endif
