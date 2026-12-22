#include "engine.h"
#include "gas.h"
#include "simd.h"
/* Afterburning: fuel, air and enough heat must meet. Below about 900 K nothing happens in the time the gas has, above 1100 K it burns within a millisecond [T] */
#define AFTER_T    1100.0     /* K   */
#define AFTER_TAU  1.0e-3     /* s   time to burn at that temperature */
#define AFTER_TA   20000.0    /* K   how steeply it speeds up with temperature */
#define AFTER_MIX  2.5e-4     /* s   never faster than fuel and air can mix */
#define AFTER_EFF  0.7        /* -   the exhaust gas model has a constant heat capacity, too small for gas this hot. Without the factor flames would be 1000 K too hot */
#define AFTER_HOLD 2.0        /* s   keep looking for fuel in the pipes this long after the last of it left a cylinder */
/* Heat capacities per litre of displacement [J/K per m3] and heat paths [T] */
#define C_COOL   24.0e6       /* water, head and the inner part of the block */
#define C_OIL    5.0e6
#define G_OILCOOL 2.0e5       /* W/K per m3  oil to coolant */
#define G_PAN    1.2e4        /* W/K per m3  oil pan and block to the air */
#define G_RAD    0.8e6        /* W/K per m3  radiator with an open thermostat, times 1 + boost */
#define THERMO_ON 360.0       /* K  thermostat starts to open, fully open 10 K higher */
#define WALL_TO_OIL 0.12      /* -  share of the cylinder heat that the oil carries away under the pistons */
#define FRIC_TO_OIL 0.5       /* -  share of the friction heat that lands in the oil */
#define COLD_FRIC 0.75        /* -  extra friction at 20 degrees, spec 3.7 gives 50% to 100% */
#define COLD_FADE 28.0        /* K  that extra shrinks by a factor of 2.7 for each step of this size */
/* Exhaust metal */
#define MET_THICK 2.2e-3      /* m   wall */
#define MET_CAP   4.0e6       /* J/m3 K   steel */
#define MET_EMIS  0.8         /* -   glowing metal radiates most of its heat */
#define MET_AIR   30.0        /* W/m2 K   air under the bonnet */
#define SIGMA     5.67e-8     /* W/m2 K4 */
#define SLOW      64          /* steps between two updates of the slow temperatures */

INL double burnt_share(double T,double dt){                    /* share of the available fuel that burns in one step */
  if(T<750)return 0;double k=dmin(m_exp(AFTER_TA*(1/AFTER_T-1/T))/AFTER_TAU,1/AFTER_MIX)*dt;return k/(1+k);}

/* The same for the cells of a pipe, four at once. Returns the fuel burned per length, summed. It has to run in every step: the two-stroke gets 4% less torque when it runs in every third */
static double burn_cells(PipeNet*N,int a,int b,double g1,double dt,double S,double Ha){
  real*r=N->r,*m=N->m,*E=N->E,*Y=N->Y,*X=N->X;vec sum=vset(0);const vec one=vset(1),zero=sum,vS=vset((real)S),iS=vset((real)(1/S)),vH=vset((real)Ha),R1=vset((real)(g1/RG)),
    kx=vset((real)(AFTER_TA*1.4426950408889634)),x0=vset((real)(1/AFTER_T)),kt=vset((real)(dt/AFTER_TAU)),km=vset((real)(dt/AFTER_MIX)),half=vset((real)0.5),cold=vset(750);
  for(int i=a;i<b;i+=4){
    vec x=vload(X+i);if(b-i<4)x=vkeep(vfirst(b-i),x);if(!vany((vmask)(x>zero)))continue;      /* no fuel here */
    const vec rr=vload(r+i),ri=one/rr,mi=vload(m+i),e=vload(E+i),y=vload(Y+i),T=(e-half*mi*mi*ri)*ri*R1;const vmask hot=(vmask)(T>=cold);if(!vany(hot))continue;
    const vec k=vkeep(hot,vmin(kt*vexp2(kx*(x0-one/T)),km)),air=vmax((rr-y-x)*iS,zero),q=vmax(vmin(x,air)*k/(one+k),zero);
    vstore(X+i,vload(X+i)-q);vstore(Y+i,y+q*(one+vS));vstore(E+i,e+q*vH);sum+=q*vload(N->ca+i);}
  return (double)(sum[0]+sum[1]+sum[2]+sum[3]);}

/* the same law inside a cylinder after its exhaust valve has opened */
void after_cylinder(Engine*e,Cyl*y){
  const Cfg*c=&e->c;double q=dmin(y->F,dmax(0,y->m-y->Y-y->F)/c->AFRstoich)*burnt_share(y->T,e->dt);if(q<=0)return;
  y->F-=q;y->Y=dmin(y->m,y->Y+q*(1+c->AFRstoich));y->E+=q*c->LHV*EFF_SI;e->h.mAfter+=q;e->h.Eafter+=q*c->LHV*EFF_SI;}

void after_exhaust(Engine*e){
  Heat*h=&e->h;const double dt=e->dt;double sum=0,mass=0;e->N.hasX=h->burning>0;
  if(h->burning>0){PipeNet*N=&e->N;const Cfg*c=&e->c;const double Ha=c->LHV*AFTER_EFF,S=c->AFRstoich;h->burning-=dt;
    for(int j=0;j<N->np;j++){if(j<2*c->ngrp&&!(j&1))continue;const Pipe*p=&N->p[j];mass+=p->dx*burn_cells(N,p->s,p->s+p->n,p->g-1,dt,S,Ha);}
    for(int i=1;i<=c->nvol;i++){Vol*v=&e->v[i];if(v->X<1e-10)continue;double q=dmin(v->X,dmax(0,v->m-v->Y-v->X)/S)*burnt_share(vol_T(v),dt);
      v->X-=q;v->Y=dmin(v->m,v->Y+q*(1+S));v->E+=q*Ha;mass+=q;}
    sum=mass*c->LHV;h->mAfter+=mass;h->Eafter+=sum;
    if(h->burning<=0){for(int i=0;i<N->nc;i++)N->X[i]=0;for(int i=0;i<=c->nvol;i++)e->v[i].X=0;}}
  h->power+=dt/(dt+0.01)*(sum/dt-h->power);}

double cold_friction(double To){double x=m_exp((293-To)*(1/COLD_FADE)),w=m_exp((293-T_WARM)*(1/COLD_FADE));return 1+COLD_FRIC*clampd((x-w)/(1-w),0,1.6);}

/* wall temperature of every exhaust pipe follows the metal of the headers. Pipes further back stay cooler, in the ratio the preset gives */
void heat_walls(Engine*e){
  PipeNet*N=&e->N;const Cfg*c=&e->c;double k=(e->h.Tm-TATM)/(T_METAL-TATM);
  for(int j=0;j<N->np;j++){if(j<2*c->ngrp&&!(j&1))continue;const Pipe*p=&N->p[j];double T0=j<2*c->ngrp?T_METAL:e->c.pipe[j-2*c->ngrp].Tw,T=dmax(TATM,TATM+(T0-TATM)*k);
    for(int i=p->s;i<=p->s+p->n;i++)N->Tw[i]=(real)T;}}

void heat_set(Engine*e,double Tcool,double Tmetal){Heat*h=&e->h;h->Tc=h->To=Tcool;h->Tm=Tmetal;h->Q0=e->tot.Q;h->W0=e->tot.Wfric;h->t=0;h->n=0;
  h->cold=clampd((343-h->Tc)/50,0,1);h->fric=cold_friction(h->To);}

/* the bare reference engine keeps its fixed temperatures */
void heat_step(Engine*e){
  Heat*h=&e->h;if(!e->k.managed){if(h->Tc!=T_WARM||h->Tm!=T_METAL){heat_set(e,T_WARM,T_METAL);heat_walls(e);}h->Q0=e->tot.Q;h->W0=e->tot.Wfric;return;}
  if(e->k.warmRate<=0){h->Q0=e->tot.Q;h->W0=e->tot.Wfric;return;}
  h->t+=e->dt;if(++h->n%SLOW)return;
  const Cfg*c=&e->c;PipeNet*N=&e->N;const double T=h->t,Vt=c->Veq,fast=dmax(1,e->k.warmRate)*T;h->t=0;
  double Q=(e->tot.Q-h->Q0)/T,W=(e->tot.Wfric-h->W0)/T;h->Q0=e->tot.Q;h->W0=e->tot.Wfric;
  double ex=h->To-h->Tc,rad=G_RAD*Vt*(1+dmax(0,c->boost))*clampd((h->Tc-THERMO_ON)/10,0,1)*(h->Tc-TATM);
  h->Tc+=fast/(C_COOL*Vt)*(Q*(1-WALL_TO_OIL)+W*(1-FRIC_TO_OIL)+G_OILCOOL*Vt*ex-rad-G_PAN*Vt*(h->Tc-TATM));
  h->To+=fast/(C_OIL*Vt)*(Q*WALL_TO_OIL+W*FRIC_TO_OIL-G_OILCOOL*Vt*ex-G_PAN*Vt*(h->To-TATM));
  h->Tc=clampd(h->Tc,TATM-60,420);h->To=clampd(h->To,TATM-60,450);
  /* headers: heat from the gas in, radiation and air out */
  double q=0,A=0;for(int j=1;j<2*c->ngrp;j+=2){const Pipe*p=&N->p[j];double a=0;
    for(int i=p->s;i<p->s+p->n;i++){A+=PI*(m_sqrt(4/PI*N->ca[i])+2*MET_THICK)*p->dx;double r=N->r[i],u=N->m[i]/r,Tg=(p->g-1)*(N->E[i]/r-0.5*u*u)/RG;a+=N->kh[i]*r*(m_abs(u)+8)*(Tg-N->Tw[i])*N->ca[i];}q+=a/e->dt*p->dx;}
  h->qMetal+=0.05*(q-h->qMetal);double T2=h->Tm*h->Tm,Ta2=TATM*TATM;
  h->Tm+=T/(MET_CAP*MET_THICK*A)*(q-MET_EMIS*SIGMA*A*(T2*T2-Ta2*Ta2)-MET_AIR*A*(h->Tm-TATM));h->Tm=clampd(h->Tm,TATM-60,1400);
  h->cold=clampd((343-h->Tc)/50,0,1);h->fric=cold_friction(h->To);
  if(h->n%(8*SLOW)==0)heat_walls(e);}
