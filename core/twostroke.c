/* twostroke.c - a cylinder with ports instead of valves. The piston uncovers them, and its underside pumps the fresh mixture through the crankcase. Spec 5.2.
 * One cycle is one turn: 0 = top dead centre. The tuned pipe behind it is an ordinary pipe of pipe.c made of cones. */
#include "cylinder.h"
#define CASE_G     1.38       /* -      crankcase gas with fuel vapour */
#define CASE_TW    350.0      /* K      crankcase wall */
#define CASE_H     250.0      /* W/m2K  heat between that wall and the gas, stirred by the crank [T] */
#define REED_DAMP  0.25       /* -      damping ratio of a petal [T] */
#define PORT_ROUND 0.003      /* m      rounded upper edge: over this height a port is narrower [T] */
#define VALVE_T    0.06       /* s      lag of the exhaust valve */

#define BURNT_MAX  2200.0     /* K      burned gas is never taken to be hotter than this while it leaves */

INL double scav_h(double T,double y){return emix(T,y)+RG*T;}
INL double opening(double s,double h){double d=s-h;return d<=0?0:d<PORT_ROUND?d*(0.5+0.5*d/PORT_ROUND):d;}
static double edge(const Engine*e,double deg){double V,a,b,c;geo_eval(&e->g,deg,&V,&a,&b,&c);return (V-e->g.Vc)/e->g.Ap;}   /* piston travel at an angle */
void case_init(Engine*e,int i){
  Case*k=&e->cs[i];const Cfg*c=&e->c;const Geo*g=&e->g;double V,a,b,d;double th=wrap720(-c->fire[i]);geo_eval(g,th,&V,&a,&b,&d);
  __builtin_memset(k,0,sizeof*k);k->V0=g->Vd/(c->caseCR-1);k->V=k->V0+g->Vc+g->Vd-V;k->T=320;k->p=PATM;k->m=PATM*k->V/RG/320;k->E=PATM*k->V/(CASE_G-1);
  k->hEx=edge(e,c->exOpen);k->hLow=edge(e,c->exOpenLow);k->hTr=edge(e,c->trOpen);k->valve=c->switchRpm>0?0:1;}

/* open area at an angle, m2, exhaust valve raised */
double port_two(const Engine*e,double th,int exhaust){double s=edge(e,th);return exhaust?opening(s,e->cs[0].hEx)*e->c.exWidth:opening(s,e->cs[0].hTr)*e->c.trWidth;}
void cylinder_two(Engine*e,int i,double dth,double dt){
  const Cfg*c=&e->c;const Geo*g=&e->g;Cyl*y=&e->cy[i];Case*k=&e->cs[i];PipeNet*N=&e->N;Totals*t=&e->tot;Ecu*u=&e->u;
  const double rpm=m_abs(engine_rpm(e)),Sp=2*c->S*rpm/60,th=y->th,s=(y->V-g->Vc)/g->Ap;
  const Pipe*in=&N->p[2*i],*ex=&N->p[2*i+1];double a[4],b[4];pipe_prim(N,end_cell(in,1),a);pipe_prim(N,end_cell(ex,0),b);
  double T1=a[2]/a[0]/RG,T2=b[2]/b[0]/RG,p01=a[2],T01=T1;if(a[1]>0){p01+=0.5*a[0]*a[1]*a[1];T01+=a[1]*a[1]/2/1004.5;}
  /* the exhaust valve lowers the upper edge of the port at low speed */
  if(c->switchRpm>0)k->valve+=((rpm>c->switchRpm)-k->valve)*(dt/VALVE_T);
  double oE=opening(s,k->hLow+(k->hEx-k->hLow)*k->valve),oT=opening(s,k->hTr);if(e->noValves)oE=oT=0;
  const double yc=clampd(y->Y/y->m,0,1),kc=clampd(k->Y/k->m,0,1),xc=y->F/y->m,kx=k->F/k->m;
  double fe=oE>0?flow(oE*c->exWidth,y->p,y->T,b[2],T2,1.32):0,ft=oT>0?flow(oT*c->trWidth,k->p,k->T,y->p,y->T,1.36):0;   /* out of the cylinder; from the crankcase into it */
  /* reed valve: a light spring blade, opened by the pressure difference */
  double w=2*PI*c->reedHz;k->v+=dt*w*(w*((a[2]-k->p)/c->reedDp-k->x)-2*REED_DAMP*k->v);k->x+=dt*k->v;
  if(k->x<0){k->x=0;k->v=dmax(0,k->v);}if(k->x>1){k->x=1;k->v=dmin(0,k->v);}
  double fr=k->x>0?flow(k->x*c->reedArea,p01,T01,k->p,k->T,1.4):0;
  /* what leaves through the exhaust while fresh gas comes in. scav = 1: everything is mixed. Above 1 the fresh gas stays away from the port, as good transfer ports do */
  double fresh=1-yc,out=c->scav==1||fresh<=1e-6?fresh:m_pow(fresh,c->scav),ye=1-out,xe=fresh>1e-6?xc*out/fresh:0;
  /* the same for the temperature: fresh gas is cool, burned gas is hot, and the mean of both is the cylinder temperature */
  double To=y->T;if(c->scav>1&&fresh>1e-3&&fresh<0.999){double Tf=dmin(y->T,k->T*m_pow(y->p/k->p,0.26)),Tb=dmin((y->T-fresh*Tf)/yc,BURNT_MAX);To=dmax(y->T,out*Tf+(1-out)*Tb);}
  double hc=emix(y->T,yc)+RG*y->T,he=scav_h(To,ye),ht=ft>0?emix(k->T,kc)+RG*k->T:hc,yt=ft>0?kc:yc,xt=ft>0?kx:xc;
  if(fe<0){he=emix(T2,b[3])+RG*T2;ye=b[3];xe=N->X[end_cell(ex,0)]/b[0];}
  pipe_massflow(N,2*i,1,fr/in->Ae[1],fr>0?T01:k->T,fr>0?a[3]:kc);
  pipe_massflow(N,2*i+1,0,fe/ex->Ae[0],fe>0?To:T2,ye);N->p[2*i+1].f[0][4]=fe/ex->Ae[0]*xe;
  if(fe>0&&xe>1e-5){e->h.burning=2;N->hasX=1;e->h.mOut+=fe*xe*dt;}
  const int closed=oE<=0&&y->liftE>0&&th>180,opened=oE>0&&y->liftE<=0&&th<180;
  y->liftI=oT;y->liftE=oE;y->flowI=ft;y->flowE=fe;k->flowR=fr;y->cam=k->valve<0.5;
  if(closed){                                                  /* the exhaust port shuts: this is the charge that burns */
    y->pr=y->p;y->Vr=y->V;y->Tr=y->T;y->air=y->m-y->Y-y->F;y->resid=y->Y/y->m;y->xb=0;y->afr=u->afr;y->out=y->knock=0;y->mf=0;
    burn_plan(e,y,rpm,1,u->spark);}
  end_gas(e,y,i,th,dt);
  if(opened)leftover(e,y,rpm);
  const double thc=th>180?th-360:th,dQ=heat_release(e,y,thc,dth,dt),q=wall_heat(e,y,i,oE>0,Sp,thc);
  /* piston: gas above, crankcase below */
  double thn=th+dth,Vn,dVn,s1,s2;geo_eval(g,thn,&Vn,&dVn,&s1,&s2);
  double dV=Vn-y->V,pmid=y->p*(1-0.5*1.35*dV/y->V)+0.5*dQ*0.33/y->V,dW=pmid*dV,pk=k->p*(1+0.5*CASE_G*dV/k->V),dWk=-pk*dV;
  e->Tgas+=(pmid-pk)*0.5*(y->dV+dVn)-c->mrec*s1*s2*e->w*e->w;e->Je+=c->mrec*s1*s1;
  y->m+=dt*(ft-fe);y->Y+=dt*(ft*yt-fe*ye);y->F=dmax(0,y->F+dt*(ft*xt-fe*xe));y->E+=dt*(ft*ht-fe*he-q)+dQ-dW;
  y->m=dmax(y->m,1e-8);y->Y=clampd(y->Y,0,y->m);double yb=y->Y/y->m;
  y->T=Tfrom(y->E/y->m,yb,y->T);if(y->T<=201||y->T>=3499)y->E=y->m*emix(y->T,yb);
  y->V=Vn;y->dV=dVn;y->p=y->m*RG*y->T/Vn;y->pmax=dmax(y->pmax,y->p);
  /* crankcase. The carburettor adds fuel to whatever air passes the reed */
  double mf=fr>0&&u->fuel?fr*(1-a[3])/u->afr:0,cp=CASE_G*RG/(CASE_G-1),A=3*g->Ap;
  k->m+=dt*(fr+mf-ft);k->Y+=dt*(fr*(fr>0?a[3]:kc)-ft*yt);k->F=dmax(0,k->F+dt*(mf-(fr<0?-fr*kx:0)-ft*xt));
  k->E+=dt*(fr*cp*(fr>0?T01:k->T)-ft*cp*(ft>0?k->T:y->T)-mf*EVAP_PORT*c->latent+CASE_H*A*(CASE_TW-k->T))-dWk;
  k->m=dmax(k->m,1e-8);k->Y=clampd(k->Y,0,k->m);k->V=k->V0+g->Vc+g->Vd-Vn;k->E=dmax(k->E,1e3*k->V);k->p=(CASE_G-1)*k->E/k->V;k->T=k->p*k->V/(k->m*RG);
  t->fuel+=mf*dt;t->massFuel+=mf*dt;t->W+=dW+dWk;if(dW<0)t->comp-=dW;t->Wpump+=dWk;t->Q+=q*dt;
  k->sum+=dmax(0,ft)*(1-kc)*dt;
  if(fe>0){t->Tex+=fe*To;t->mex+=fe;}
  if(th<=180&&thn>180){t->pmax+=y->pmax;t->npmax++;y->pmaxLast=y->pmax;y->pmax=0;}
  if(thn>=360){thn-=360;k->del=k->sum;k->sum=0;}               /* fresh gas pumped over in the last turn */
  y->th=thn<0?thn+360:thn;
}
