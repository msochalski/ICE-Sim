/* rotary.c - what a Wankel engine does differently: ports in the housing and gas slipping past the apex seals. Spec 5.3.
 * A chamber is treated like a cylinder whose four strokes last 270 degrees of the shaft each. Chambers 3r, 3r+1 and 3r+2 belong to rotor r. */
#include "engine.h"
#include "gas.h"
#define PORT_FADE 250.0        /* rpm  range over which the valve of an extra port opens */
double port_area(const Cfg*c,double th,double rpm,int exhaust,double*open){
  double A=0,all=0;for(int i=0;i<c->nport;i++){const PortCfg*p=&c->port[i];if(p->exhaust!=exhaust)continue;all+=p->area;
    double x=dmin(th-p->open,p->close-th)/p->ramp;if(x<=0)continue;x=dmin(x,1);
    A+=p->area*x*x*(3-2*x)*(p->onRpm>0?clampd((rpm-p->onRpm)/PORT_FADE,0,1):1);}
  *open=all>0?A/all:0;return A;}
/* the three chambers of a rotor are only separated by the seals at its tips */
void apex_leak(Engine*e){
  const Cfg*c=&e->c;if(c->apexLeak<=0)return;
  for(int r=0;r<e->nc;r+=3)for(int k=0;k<3;k++){Cyl*a=&e->cy[r+k],*b=&e->cy[r+(k+1)%3];
    double f=flow(c->apexLeak,a->p,a->T,b->p,b->T,1.33);const Cyl*s=f>0?a:b;double y=s->Y/s->m,x=s->F/s->m,h=emix(s->T,y)+RG*s->T;
    a->lk[0]-=f;b->lk[0]+=f;a->lk[1]-=f*h;b->lk[1]+=f*h;a->lk[2]-=f*y;b->lk[2]+=f*y;a->lk[3]-=f*x;b->lk[3]+=f*x;}}
