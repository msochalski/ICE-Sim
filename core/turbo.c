/* turbo.c - the way of the air from the filter to the plenum. Spec 4.1. Compressor and turbine follow simple similarity laws,
 * so one set of curves fits every size. The reference kernel has no turbo shaft: core/test/test.c checks this file by itself. */
#include "engine.h"
#include "gas.h"
#define CP_AIR 1004.5         /* J/kg K */
#define K_AIR  (0.4/1.4)      /* (g-1)/g of air */
#define K_EXH  (0.33/1.33)    /* (g-1)/g of exhaust gas */
/* Compressor: head coefficient psi = isentropic enthalpy rise / U^2 over flow coefficient phi = flow / (density * pi*r^2 * U). [T] */
#define PSI_TOP 0.54          /* -  highest head, at the surge line */
#define PSI_0   0.34          /* -  head at zero flow. Below the surge line the head falls, and that makes the flow unstable */
#define PHI_S   0.036         /* -  surge line. Real wheels with a ported shroud reach about this value */
#define PHI_MAX 0.235         /* -  choked: no pressure rise is left */
#define PSI_LIN 0.3           /* -  part of the fall towards choke that is a straight line, the rest is a parabola */
#define PSI_REV 20.0          /* -  resistance against flow running backwards */
#define PHI_OPT 0.100         /* -  best efficiency */
#define ETA_FALL 0.40         /* -  how fast the efficiency drops away from it */
/* Turbine */
#define U_C0    0.65          /* -  blade speed / jet speed of best efficiency */
#define ETA_MECH 0.96         /* -  bearings */
#define BEAR_T  2.0e-4        /* Nm    constant bearing drag */
#define BEAR_W  4.0e-7        /* Nm s  drag that grows with speed: about 160 W at 190,000 rpm */
#define SEQ_LEAK 0.06         /* -  gas that keeps the sleeping turbo of a sequential pair turning */
#define SEQ_T   0.15          /* s  time to open or close that turbine valve, and to engage a clutch */
/* Boost control: position of wastegate, vanes or bypass */
#define CTL_P   1.0           /* 1/bar */
#define CTL_I   1.6           /* 1/(bar s) */
#define BYP_P   1.0           /* 1/bar      bypass valve next to Roots or screw rotors. More than this and the valve follows every single intake stroke */
#define BYP_I   8.0           /* 1/(bar s)  no shaft has to spin up here, so it may correct faster than a wastegate */
#define CTL_D   0.05          /* s/bar  opens early while the boost climbs fast: steadies the loop, more boost means more exhaust means more boost */
#define CTL_DT  0.02          /* s  smoothing of that rate */
#define CTL_T   0.03          /* s  actuator lag */
#define SENSE_T 0.015         /* s  pressure sensor lag */
#define RELIEF_T 0.012        /* s  relief valve lag */
#define BELT_ETA 0.96         /* -  belt or gears of a supercharger */
#define ROTOR_DRAG 6.0e-6     /* Nm s per litre of displacement  bearings and gears of Roots and screw rotors */
#define BYPASS_T 0.05         /* s  bypass valve lag */
#define QUICK_J 0.3           /* -  share of the rotor inertia while a bench run warms up */

void air_init(Air*a,const Cfg*c){
  __builtin_memset(a,0,sizeof*a);for(int i=0;i<c->nch;i++)vol_init(&a->ch[i],c->Vch[i],1.4,TATM,0,PATM);
  for(int i=0;i<c->nstage;i++){a->st[i].on=c->st[i].onRpm>0?0:1;a->st[i].bypass=1;a->st[i].pr=1;}a->closed=1;}

typedef struct{double p,T,y;Vol*v;}Node;
static Node node(Engine*e,int n){Vol*v=n==NODE_PLENUM?&e->v[0]:&e->a.ch[n-1];if(n==NODE_AIR)return(Node){PATM,TATM,0,0};return(Node){vol_p(v),vol_T(v),v->Y/v->m,v};}
/* m kg/s arrive at b with temperature T; negative: they leave it at its own temperature towards a */
static void move(Engine*e,const Node*a,const Node*b,double m,double T){
  double h=m*CP_AIR*(m>0?T:b->T),y=m*(m>0?a->y:b->y);
  if(b->v){b->v->dm+=m;b->v->dE+=h;b->v->dY+=y;}else{e->tot.massIn-=m*e->dt;e->a.mdotMouth-=m;}
  if(a->v){a->v->dm-=m;a->v->dE-=m*CP_AIR*(m>0?a->T:b->T);a->v->dY-=y;}else{e->tot.massIn+=m*e->dt;e->a.mdotMouth+=m;}}
static double cooled(const StageCfg*s,double T){return T-s->icEps*dmax(0,T-TATM);}

/* turbo or centrifugal compressor. The air in the duct is pushed by the difference between what the wheel can hold and what the volume behind it has.
 * With too little flow that balance is unstable: the flow swings back and forth by itself. That is surge, nothing else is added for it. */
static void centrifugal(Engine*e,const StageCfg*s,Stage*q,const Node*a,const Node*b,double dt,int check){
  double rho=a->p/RG/a->T,A=PI*s->rc*s->rc,U=q->w*s->rc,v=q->m/(rho*A),phi=v/dmax(U,1),dh;   /* v = flow speed scale, phi = v/U */
  if(v<0)dh=PSI_0*U*U+PSI_REV*v*v;
  else if(phi<PHI_S){double x=phi/PHI_S;dh=(PSI_0+(PSI_TOP-PSI_0)*x*x*(3-2*x))*U*U;}
  else{double d=(v-PHI_S*U)/(PHI_MAX-PHI_S);dh=PSI_TOP*(U*U-PSI_LIN*d*U-(1-PSI_LIN)*d*d);}
  double x=(phi-PHI_OPT)/PHI_OPT,eta=dmax(0.3,s->etaC*(1-ETA_FALL*x*x)),r=dmax(0.2,1+dh/(CP_AIR*a->T)),pr=m_pow(r,1/K_AIR);
  /* torque: the spec's compressor power divided by the speed. In reversed flow the wheel still churns the gas */
  double use=dmax(dh,0)/eta;if(v<0)use=PSI_0*U*U/0.5;
  q->tauC=m_abs(q->m)*use/dmax(q->w,1);q->power=q->tauC*q->w;q->eta=q->m>0&&dh>0?eta:0;q->pr=pr;q->phi=phi;
  double T=a->T+use/CP_AIR,loss=s->icLoss*q->m*m_abs(q->m);
  move(e,a,b,q->m,cooled(s,T));
  q->m+=dt*s->ductA/s->ductL*(a->p*pr-loss-b->p);if(check&&q->m<0)q->m=0;}

/* Roots and screw: a fixed volume per turn, minus what leaks back through the gaps */
static void displacer(Engine*e,const StageCfg*s,Stage*q,const Node*a,const Node*b){
  double turns=q->w/(2*PI),m=a->p/RG/a->T*s->Vs*turns,back=flow(s->leak,b->p,b->T,a->p,a->T,1.4),r=b->p/a->p,P;
  double is=CP_AIR*a->T*(m_pow(dmax(r,1),K_AIR)-1);
  if(s->kind==ST_ROOTS)P=s->Vs*turns*dmax(0,b->p-a->p)/s->etaC;   /* pushes against the full pressure from the start */
  else P=m*is/s->etaC;                                         /* compresses inside, close to the ideal path */
  q->power=P;q->m=m-back;q->pr=r;q->eta=P>1&&q->m>0?dmin(1,q->m*is/P):0;q->phi=0;
  q->tauC=(q->w>1?P/q->w:0)+ROTOR_DRAG*s->Vs*1e3*q->w;
  if(m>0)move(e,a,b,m,cooled(s,a->T+P/dmax(m,1e-9)/CP_AIR));
  move(e,b,a,back,b->T);}

/* everything between the air filter and the plenum, before the pipes move. th = throttle area */
void air_step(Engine*e,double Ath,double demand){
  const Cfg*c=&e->c;Air*a=&e->a;const double dt=e->dt,rpm=engine_rpm(e);Node nd[MAXCH+2];
  for(int i=0;i<c->nch;i++){a->ch[i].dm=a->ch[i].dE=a->ch[i].dY=0;}for(int i=-1;i<=c->nch;i++)nd[i+1]=node(e,i);
  a->mdotMouth=0;a->Tq=0;a->J=0;
#define ND(i) (&nd[(i)+1])
  /* boost control */
  double p=ND(c->thrFrom>0?c->thrFrom:NODE_PLENUM)->p;e->boost=p/PATM-1;e->psrc=c->thrFrom>0?p:PATM;
  a->pf+=dt/(dt+SENSE_T)*(e->boost-a->pf);a->target=c->nboost||c->boost>0?cfg_boost(c,rpm)*demand:10;
  const int fast=c->thrFrom<=0;const double kp=fast?BYP_P:CTL_P,ki=fast?BYP_I:CTL_I,kd=fast?0:CTL_D;double err=a->target-a->pf,u;a->rate+=dt/(dt+CTL_DT)*((a->pf-a->pd)/CTL_DT-a->rate);a->pd+=dt/(dt+CTL_DT)*(a->pf-a->pd);u=kp*err+a->I-kd*a->rate;if((u<1||err<0)&&(u>0||err>0))a->I=clampd(a->I+ki*err*dt,0,1);
  a->closed+=dt/(dt+CTL_T)*(clampd(u,0,1)-a->closed);a->gate=1-a->closed;
  /* compressors */
  for(int i=0;i<c->nstage;i++){const StageCfg*s=&c->st[i];Stage*q=&a->st[i];const Node*from=ND(s->from),*to=ND(s->to);
    double want=(s->onRpm>0&&rpm<s->onRpm-(q->on>0.5?150:0))||(s->offRpm>0&&rpm>s->offRpm+(q->on>0.5?150:0))?0:1;
    if(s->kind!=ST_TURBO&&s->offRpm>0&&demand<0.3)want=0;      /* a supercharger with a clutch rests while the driver asks for little */
    q->on=clampd(q->on+(want>q->on?1:-1)*dt/SEQ_T,want>q->on?0:want,want>q->on?want:1);
    if(s->kind!=ST_TURBO)q->w=dmax(0,s->ratio*e->w*q->on);
    if(s->kind==ST_TURBO||s->kind==ST_CENTRIFUGAL)centrifugal(e,s,q,from,to,dt,s->onRpm>0);else displacer(e,s,q,from,to);
    if(s->kind!=ST_TURBO){                                     /* the crank turns it */
      a->Tq+=s->ratio*q->on*q->tauC/BELT_ETA;a->J+=s->J*s->ratio*s->ratio*q->on;
      if(s->bypass>0){                                         /* opens on vacuum in front of the rotors, when the clutch is open, and to hold the boost */
        double o=dmax(clampd((0.93*PATM-from->p)/(0.15*PATM),0,1),a->gate);if(s->from<=0||q->on<0.5)o=dmax(o,1-q->on);
        q->bypass+=dt/(dt+BYPASS_T)*(o-q->bypass);double f=flow(s->bypass*q->bypass,from->p,from->T,to->p,to->T,1.4);move(e,from,to,f,from->T);}}
    q->ang+=q->w*dt/(2*PI);if(q->ang>=1)q->ang-=(double)(long)q->ang;}
  /* throttle */
  {const Node*x=ND(c->thrFrom),*y=ND(c->thrTo);double d=x->p-y->p,T=d>0?x->T:y->T,f=flow_end(flow(Ath,x->p,x->T,y->p,y->T,1.4),d,1.4*RG*T*((x->v?1/x->v->V:0)+(y->v?1/y->v->V:0)),e->dt);move(e,x,y,f,x->T);e->mdotIn=f;}
  /* relief valve: the pressure behind the throttle holds it shut, so it opens when the driver lets go under boost */
  a->mdotRelief=a->jetRelief=0;
  if(c->relief!=RV_NONE&&c->thrFrom>0){const Node*x=ND(c->thrFrom),*air=ND(NODE_AIR);double o=x->p>PATM?clampd((x->p-ND(NODE_PLENUM)->p-c->reliefDp)/(0.2*c->reliefDp),0,1):0;
    a->relief+=dt/(dt+RELIEF_T)*(o-a->relief);
    if(a->relief>1e-3){double f=flow(c->reliefA*a->relief,x->p,x->T,PATM,TATM,1.4);if(f>0){double mouth=a->mdotMouth;move(e,x,air,f,x->T);if(c->relief==RV_RECIRC)a->mdotMouth=mouth-f;
      a->mdotRelief=f;a->jetRelief=f*m_sqrt(2*CP_AIR*x->T*dmax(0,1-m_pow(PATM/x->p,K_AIR)));}}}
  for(int i=0;i<c->nstage;i++)a->st[i].tauT=0;}

/* one turbine with its wastegate between two exhaust volumes. Turbine power is taken out of the gas, so the exhaust behind it is cooler */
void turbine_step(Engine*e,const OrificeCfg*o,Vol*va,Vol*vb){
  const StageCfg*s=&e->c.st[o->stage];Stage*q=&e->a.st[o->stage];
  double pa=vol_p(va),pb=vol_p(vb),Ta=vol_T(va),Tb=vol_T(vb),cp=va->g*RG/(va->g-1),A=(o->areaMin+(o->area-o->areaMin)*(1-e->a.closed));
  if(s->onRpm>0)A*=SEQ_LEAK+(1-SEQ_LEAK)*q->on;
  double f=flow(A,pa,Ta,pb,Tb,va->g),g=o->gate>0?flow(o->gate*e->a.gate,pa,Ta,pb,Tb,va->g):0,Tt=Ta;
  if(f>0){double C0=m_sqrt(2*cp*Ta*dmax(0,1-m_pow(dmin(1,pb/pa),K_EXH)));
    double tau=dmax(0,f*s->rt*s->etaT*0.5*(2*C0/U_C0-q->w*s->rt/(U_C0*U_C0)));   /* efficiency is a parabola over blade speed / jet speed */
    q->tauT+=tau;Tt=Ta-tau*q->w/(f*cp);}
  double m=f+g,h=f*cp*(f>0?Tt:Tb)+g*cp*(g>0?Ta:Tb),y=m*(m>0?va->Y/va->m:vb->Y/vb->m);
  double z=m*(m>0?va->X/va->m:vb->X/vb->m);va->dX-=z;vb->dX+=z;
  va->dm-=m;va->dE-=f*cp*(f>0?Ta:Tb)+g*cp*(g>0?Ta:Tb);va->dY-=y;vb->dm+=m;vb->dE+=h;vb->dY+=y;}

/* after the exhaust side is known: rotor speeds and charge volumes */
void air_finish(Engine*e){
  const Cfg*c=&e->c;Air*a=&e->a;const double dt=e->dt;
  for(int i=0;i<c->nstage;i++){const StageCfg*s=&c->st[i];Stage*q=&a->st[i];if(s->kind!=ST_TURBO)continue;
    double J=s->J*(e->k.quick?QUICK_J:1),tm=s->motor>0&&a->target>a->pf+0.03&&a->target>0.1?dmin(s->motor/dmax(q->w,1),s->motor/3000):0;
    double drag=BEAR_T+BEAR_W*q->w;q->w+=dt/J*(ETA_MECH*q->tauT+tm-q->tauC);q->w=dmax(0,q->w-dt/J*drag);}
  for(int i=0;i<c->nch;i++)vol_step(&a->ch[i],dt);}

void air_prime(Engine*e){const Cfg*c=&e->c;double b=c->nboost||c->boost>0?cfg_boost(c,engine_rpm(e)):0.3,p=PATM*(1+b);
  for(int i=0;i<c->nch;i++){double q=i+1==c->thrFrom?p:PATM;Vol*v=&e->a.ch[i];v->m=q*v->V/RG/315;v->E=q*v->V/(v->g-1);v->Y=0;}
  for(int i=0;i<c->nstage;i++)if(c->st[i].kind==ST_TURBO)e->a.st[i].w=m_sqrt(CP_AIR*TATM*(m_pow(1+b,K_AIR)-1)/PSI_TOP)*1.05/c->st[i].rc;}
