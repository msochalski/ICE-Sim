#include "engine.h"
#include "gas.h"
#include "cylinder.h"
#define THROTTLE_CD 0.85      /* -  discharge coefficient of the throttle bore */
#define CRANKCASE_T 340.0     /* K */
#define DYNO_BW     25.0      /* rad/s  bandwidth of the dyno speed controller: stiff enough for 900 Nm at once, still too slow to touch the firing pulses */
#define STARTER_J   0.0012    /* kg m2 per Nm of stall torque: the starter armature seen through its gears. It carries the engine over compression */
#define GAMMA_IN    1.4       /* -  intake pipes and plenum */
#define GAMMA_EX    1.33      /* -  exhaust pipes */
#define WALL_IN 330.0         /* K  intake runner wall */

#define FLAP_S    0.25        /* s  time the exhaust valve needs */
#define FLAP_PEDAL 0.7        /* -  it also opens at this much throttle */
static void necks_and_valve(Engine*e){
  const Cfg*c=&e->c;const double dt=e->dt;
  for(int i=0;i<c->nneck;i++){const NeckCfg*k=&c->neck[i];neck_step(&e->v[k->a+1],&e->v[k->b+1],k->A,k->L,&e->neck[i],dt);}
  if(!c->hasFlap)return;const double n=engine_rpm(e),h=e->flapOn?0.92:1;
  e->flapOn=e->k.flap==1||(e->k.flap==0&&(n>c->flapRpm*h||(e->k.pedal>FLAP_PEDAL*h&&n>c->idle*1.3)));e->flap=clampd(e->flap+(e->flapOn?dt:-dt)/FLAP_S,0,1);
  for(int i=0;i<c->npipe;i++)if(c->pipe[i].valve)e->N.p[2*c->ngrp+i].open=e->flap*e->flap*(3-2*e->flap);
}

void engine_init(Engine*e,const Cfg*cfg,double fs,double dx){
  __builtin_memset(e,0,sizeof*e);e->c=*cfg;const Cfg*c=&e->c;
  e->fs=fs;e->dt=1/fs;e->each=fs<36000?2:4;e->nc=c->ncyl;e->rng.s=1;e->k.managed=1;ecu_init(&e->u,c);car_init(&e->car,c);
  if(c->kind==KIND_ROTARY)geo_rotary(&e->g,c->ecc,c->rotR,c->rotW,c->CR);else geo_init(&e->g,c->B,c->S,c->rod,c->CR,c->pinOff);e->B02=3.26*m_pow(c->B,-0.2);
  net_init(&e->N,e->dt);
  /* pipes 2i and 2i+1 are the intake runner and header of cylinder or rotor i, the others follow */
  for(int k=0;k<c->ngrp;k++){int i=c->kind==KIND_ROTARY?3*k:k;
    net_add(&e->N,c->Lin,c->Din,dx,GAMMA_IN,WALL_IN,310,0);
    if(c->nsec)net_add_cones(&e->N,c->nsec,c->secL,c->secD0,c->secD1,dx*c->headerCell,GAMMA_EX,T_METAL,900,1);
    else net_add(&e->N,c->Lex[i],c->Dex,dx*c->headerCell,GAMMA_EX,T_METAL,900,1);}
  for(int i=0;i<c->npipe;i++){const ExPipeCfg*p=&c->pipe[i];
    double L=p->L+c->endCorr*p->D/2*((p->from==END_OUTLET)+(p->to==END_OUTLET));
    net_add(&e->N,L,p->D,dx*p->cell,p->g,p->Tw,p->T0,p->y0);Pipe*q=&e->N.p[e->N.np-1];q->wool=p->wool;if(p->valve)q->open=0;}
  for(int i=c->npipe-1;i>=0;i--)if(c->pipe[i].to==END_OUTLET)e->aOut[c->pipe[i].toIx]=e->N.p[2*c->ngrp+i].Ae[1];
  for(int i=0;i<c->ntap;i++){const Pipe*p=&e->N.p[2*c->ngrp+c->tapPipe[i]];int k=(int)(c->tapAt[i]*p->n);e->tap[i]=k<1?1:k>p->n-2?p->n-2:k;}
  vol_init(&e->v[0],c->Vpl,GAMMA_IN,c->Tint,0,PATM);
  for(int i=0;i<c->nvol;i++){const VolCfg*v=&c->vol[i];vol_init(&e->v[i+1],v->V,v->g,v->T0,v->y0,PATM);}
  for(int i=0;i<c->ncyl;i++){const int k=2*c->grp[i];if(c->grp[i]==(i?c->grp[i-1]:-1))continue;e->vend[e->nend++]=(VolEnd){(short)k,0,0};e->vend[e->nend++]=(VolEnd){(short)(k+1),1,(short)(c->col[i]+1)};}
  for(int i=0;i<c->npipe;i++)for(int end=0;end<2;end++)if((end?c->pipe[i].to:c->pipe[i].from)==END_VOLUME)e->vend[e->nend++]=(VolEnd){(short)(2*c->ngrp+i),(short)end,(short)((end?c->pipe[i].toIx:c->pipe[i].fromIx)+1)};
  air_init(&e->a,c);e->psrc=PATM;e->Je=c->J;
  for(int i=0;i<c->ncyl;i++){Cyl*y=&e->cy[i];double a,b;y->th=wrap720(-c->fire[i]);if(c->kind==KIND_TWO){if(y->th>=360)y->th-=360;case_init(e,i);}geo_eval(&e->g,y->th,&y->V,&y->dV,&a,&b);
    y->T=400;y->p=PATM;y->m=PATM*y->V/RG/400;y->E=y->m*emix(400,0);y->pr=PATM;y->Vr=e->g.Vd+e->g.Vc;y->Tr=330;y->dur=40;y->xb=1;y->afr=c->AFR;y->lam=1;y->est=PATM;
    y->cam=c->switchRpm>0;}
  e->k.warmRate=1;engine_fuel(e);heat_set(e,T_WARM,T_METAL);
}
/* The engine keeps running while its data change. With outside pressure everywhere it would flare up, so the intake, the cylinders and the
 * charge pipes start at the pressure they had, and turbos at the same tip speed. */
void engine_carry(Engine*e,const Cfg*c0,const Vol*pl,const Air*a){
  const Cfg*c=&e->c;double p=vol_p(pl),T=vol_T(pl);vol_init(&e->v[0],c->Vpl,GAMMA_IN,T,pl->Y/pl->m,p);
  for(int k=0;k<c->ngrp;k++){const Pipe*q=&e->N.p[2*k];for(int i=q->s;i<q->s+q->n;i++){e->N.r[i]=(real)(p/RG/310);e->N.E[i]=(real)(p/(q->g-1));e->N.Y[i]=0;}}
  if(c->kind!=KIND_TWO)for(int i=0;i<c->ncyl;i++){Cyl*y=&e->cy[i];double f=p/y->p;y->p*=f;y->m*=f;y->E*=f;y->pr=y->est=p;}
  if(c->nch!=c0->nch||c->nstage!=c0->nstage)return;
  for(int i=0;i<c->nch;i++)vol_init(&e->a.ch[i],c->Vch[i],1.4,vol_T(&a->ch[i]),a->ch[i].Y/a->ch[i].m,vol_p(&a->ch[i]));
  for(int i=0;i<c->nstage;i++){Stage*s=&e->a.st[i];if(c->st[i].kind!=c0->st[i].kind)continue;*s=a->st[i];if(c->st[i].kind==ST_TURBO)s->w*=c0->st[i].rc/c->st[i].rc;}
  e->a.closed=a->closed;e->a.I=a->I;e->a.pf=a->pf;e->a.pd=a->pd;e->a.gate=a->gate;}
void engine_fuel(Engine*e){e->knScale=knock_scale(e->c.octane)/e->c.holdOut;}

/* fuel for this cycle [kg]. Port injectors spray before the valve opens, so they work with an estimate of the air, and part of the fuel takes the detour over the port wall */
static double inject(Engine*e,Cyl*y,double rpm,int on){
  const Ecu*u=&e->u;double w=on?(e->c.di?y->air:y->est)/u->afr*u->trim:0;if(e->c.di)return w;
  double X=ECU.wetX+ECU.wetXcold*u->cold,tau=ECU.wetTau+ECU.wetTauCold*u->cold,ev=y->film*(1-m_exp(-60*e->c.cycRev/dmax(rpm,60)/tau));
  double in=on?dmax(0,w+ECU.wetComp*((w-ev)/(1-X)-w)):0;y->film+=X*in-ev;return (1-X)*in+ev;}

static void cylinder(Engine*e,int i,double dth,double dt,double*T1o,double*T2o){
  const Cfg*c=&e->c;const Geo*g=&e->g;Cyl*y=&e->cy[i];PipeNet*N=&e->N;Totals*t=&e->tot;
  const double rpm=m_abs(engine_rpm(e)),Sp=2*c->S*rpm/60,th=y->th;
  const CamCfg*cam=&c->cam[y->cam];
  double xi=wrap720(th-360+cam->ivo)/(cam->ivo+180+cam->ivc),xe=wrap720(th-180+cam->evo)/(cam->evo+180+cam->evc);
  double Li=valve_lift(xi,cam->Li),Le=valve_lift(xe,cam->Le);if(e->noValves)Li=Le=0;
  int pi=2*c->grp[i],pe=pi+1;const Pipe*in=&N->p[pi],*ex=&N->p[pe];double a[4],b[4];
  pipe_prim(N,end_cell(in,1),a);pipe_prim(N,end_cell(ex,0),b);
  double T1=a[2]/a[0]/RG,T2=b[2]/b[0]/RG,p1=a[2],p2=b[2],yc=clampd(y->Y/y->m,0,1);
  double p01=p1,T01=T1;if(a[1]>0){p01+=0.5*a[0]*a[1]*a[1];T01+=a[1]*a[1]/2/1004.5;}
  const int rot=c->kind==KIND_ROTARY;double Ai,Ae;
  if(rot){Ai=port_area(c,th,rpm,0,&Li);Ae=port_area(c,th,rpm,1,&Le);Li*=cam->Li;Le*=cam->Le;}   /* lift only stands for "how far open" here */
  else{Ai=valve_area(c->ni,c->Di,Li);Ae=valve_area(c->ne,c->De,Le);}
  Ai=dmin(Ai,in->Ae[1]);Ae=dmin(Ae,ex->Ae[0]);                  /* a pipe narrower than the open valve lets through no more than its own section */
  double fi=Li>0?flow(Ai,p01,T01,y->p,y->T,1.37):0;            /* + into the cylinder */
  double fe=Le>0?flow(Ae,y->p,y->T,p2,T2,1.32):0;              /* + out of the cylinder */
  double fl=c->leak>0?flow(c->leak,y->p,y->T,PATM,CRANKCASE_T,1.35):0;           /* ring gaps, + out */
  double xc=y->F/y->m,xf=xc,hc=emix(y->T,yc)+RG*y->T,hi=hc,yi=yc,he=hc,ye=yc,hl=hc,yl=yc;
  if(fi>0){hi=emix(T01,a[3])+RG*T01;yi=a[3];}
  if(fe<0){he=emix(T2,b[3])+RG*T2;ye=b[3];xf=N->X[end_cell(ex,0)]/b[0];}
  if(fl<0){hl=emix(CRANKCASE_T,0)+RG*CRANKCASE_T;yl=0;}
  if(rot){double*q=e->pf[c->grp[i]],s=1/in->Ae[1],o=1/ex->Ae[0],hI=fi*(fi>0?T01:y->T),hE=fe*(fe>0?y->T:T2);   /* three chambers share the pipes, engine_step hands over the sum */
    q[0]+=fi*s;q[1]+=hI*s*in->g*RG/(in->g-1);q[2]+=fi*s*yi;q[3]+=fe*o;q[4]+=hE*o*ex->g*RG/(ex->g-1);q[5]+=fe*o*ye;q[6]+=fe*o*xf;}
  else{pipe_massflow(N,pi,1,fi/in->Ae[1],fi>0?T01:y->T,yi);
    pipe_massflow(N,pe,0,fe/ex->Ae[0],fe>0?y->T:T2,ye);N->p[pe].f[0][4]=fe/ex->Ae[0]*xf;}
  y->liftI=Li;y->liftE=Le;y->flowI=fi;y->flowE=fe;

  double fr;Ecu*u=&e->u;const int man=e->k.managed&&!c->diesel;
  if(man&&!c->di&&crossed(th,dth,wrap720(360-cam->ivo),&fr))y->est=vol_p(&e->v[0]);   /* a real control unit knows the air fill from speed and intake pressure, but only as it is when it injects */
  /* intake valve closes: the charge of this cycle is known, decide fuel, timing and burn length */
  if(crossed(th,dth,540+cam->ivc,&fr)){
    y->pr=y->p;y->Vr=y->V;y->Tr=y->T;y->air=y->m-y->Y-y->F;y->resid=y->Y/y->m;y->xb=0;y->afr=u->afr;y->out=y->knock=0;
    int fuel=u->fuel,burn=u->spark;
    if(man){if(u->share>0&&(e->skip+=u->share)>=1){e->skip-=1;fuel=0;}
      if(u->late&&rng_uni(&e->rng)>2*ECU.popHit-1)fuel=0;
      if(!c->di)y->est=y->air*clampd(y->est/vol_p(&e->v[0]),0.5,1.6);y->mf=inject(e,y,rpm,fuel);}
    else y->mf=fuel?y->air/u->afr*(c->diesel?u->load:1):0;
    burn_plan(e,y,rpm,fuel,burn);}
  end_gas(e,y,i,th,dt);
  if(crossed(th,dth,180-cam->evo,&fr))leftover(e,y,rpm);
  if(y->F>0&&y->out)after_cylinder(e,y);
  const double thc=th>360?th-720:th,dQ=heat_release(e,y,thc,dth,dt);
  const double q=wall_heat(e,y,i,Li>0||Le>0,Sp,thc);
  /* piston work with a predicted mid-step pressure */
  double thn=th+dth,Vn,dVn,s1,s2;geo_eval(g,thn,&Vn,&dVn,&s1,&s2);
  double dV=Vn-y->V,pmid=y->p*(1-0.5*1.35*dV/y->V)+0.5*dQ*0.33/y->V,dW=pmid*dV;
  e->Tgas+=(pmid-PATM)*0.5*(y->dV+dVn)*c->turn-c->mrec*s1*s2*e->w*e->w;e->Je+=c->mrec*s1*s1;
  y->m+=dt*(fi-fe-fl);y->Y+=dt*(fi*yi-fe*ye-fl*yl);y->F=dmax(0,y->F-dt*(fe*xf+dmax(0,fl)*xc-dmin(0,fi)*xc));y->E+=dt*(fi*hi-fe*he-fl*hl-q)+dQ-dW;
  if(rot){y->m+=y->lk[0]*dt;y->E+=y->lk[1]*dt;y->Y+=y->lk[2]*dt;y->F=dmax(0,y->F+y->lk[3]*dt);y->lk[0]=y->lk[1]=y->lk[2]=y->lk[3]=0;}   /* past the apex seals */
  y->m=dmax(y->m,1e-7);y->Y=clampd(y->Y,0,y->m);double yb=y->Y/y->m;
  y->T=Tfrom(y->E/y->m,yb,y->T);if(y->T<=201||y->T>=3499)y->E=y->m*emix(y->T,yb);
  y->V=Vn;y->dV=dVn;y->p=y->m*RG*y->T/Vn;y->pmax=dmax(y->pmax,y->p);
  t->W+=dW;if(dW<0)t->comp-=dW;if(th>180&&th<540)t->Wpump+=dW;t->Q+=q*dt;
  if(fe>0){t->Tex+=fe*y->T;t->mex+=fe;}
  if(fl>0)t->massOut+=fl*dt;else t->massIn-=fl*dt;
  if(crossed(th,dth,180,&fr)){t->pmax+=y->pmax;t->npmax++;y->pmaxLast=y->pmax;y->pmax=0;}
  if(thn>=720){thn-=720;                                       /* firing TDC: every valve is shut, safe to change the lobes */
    if(c->switchRpm>0){if(rpm>c->switchRpm)y->cam=0;else if(rpm<c->switchRpm-(e->k.managed?200:0))y->cam=1;}}
  y->th=thn<0?thn+720:thn;*T1o=T1;*T2o=T2;
}

void engine_step(Engine*e){
  const Cfg*c=&e->c;PipeNet*N=&e->N;const double dt=e->dt;Totals*t=&e->tot;
  e->u.cold=e->h.cold;e->u.Tm=e->h.Tm;e->u.boost=e->a.pf;{const double foot=e->k.pedal;if(e->k.mode==MODE_CAR)e->k.pedal=e->car.gas;ecu_step(&e->u,c,&e->k,e->w,dt);e->k.pedal=foot;}e->sev*=1-dt*4;
  if(e->k.mode==MODE_FIXED)e->w=e->k.target*PI/30;
  const double dth=e->dth=e->w*dt/DEG*c->turn;
  /* air supply */
  Vol*pl=&e->v[0];const int shaft=c->nstage>0&&!e->k.fixedBoost;
  double Ath=PI/4*c->Dthr*c->Dthr*THROTTLE_CD*(c->diesel?1:e->u.area),demand=(c->diesel?dmin(1,e->u.load*1.15):clampd(e->k.pedal*1.15,0,1))*(e->u.fuel?1:0);
  if(shaft)air_step(e,Ath,demand);
  else{                                                        /* no compressor, or a set pressure in front of the throttle like engine_ref.c */
    e->boost=c->boost>0?cfg_boost(c,engine_rpm(e)):0;e->psrc=PATM*(1+e->boost);
    double pp=vol_p(pl),Tp=vol_T(pl),mt=flow_end(flow(Ath,e->psrc,c->Tint,pp,Tp,1.4),e->psrc-pp,pl->g*RG*c->Tint/pl->V,dt);
    pl->dm+=mt;pl->dE+=mt*1004.5*(mt>0?c->Tint:Tp);pl->dY+=mt>0?0:mt*pl->Y/pl->m;e->mdotIn=mt;t->massIn+=mt*dt;}
  /* pipe ends at volumes and in the open */
  for(int i=0;i<c->ntap;i++)tap_read(N,2*c->ngrp+c->tapPipe[i],e->tap[i],&e->v[1+c->nvol+i]);
  pipe_volumes(N,e->nend,e->vend,e->v);
  necks_and_valve(e);
  for(int o=0;o<c->nout;o++)e->mdotOut[o]=e->jet[o]=e->velOut[o]=0;
  for(int i=0;i<c->npipe;i++){const ExPipeCfg*p=&c->pipe[i];int ip=2*c->ngrp+i;
    for(int end=0;end<2;end++){int k=end?p->to:p->from,ix=end?p->toIx:p->fromIx;
      if(k==END_VOLUME)continue;
      if(k==END_OUTLET){const Pipe*q=&N->p[ip];e->velOut[ix]+=pipe_reservoir(N,ip,end,PATM,TATM,0)*q->Ae[end]/e->aOut[ix];double s=(end?1:-1)*q->Ae[end],o=s*q->f[end][0],w[4];
        pipe_prim(N,end_cell(q,end),w);e->mdotOut[ix]+=o;e->jet[ix]+=w[0]*w[1]*w[1]*q->Ae[end];t->massOut+=o*dt;}
      else pipe_massflow(N,ip,end,0,300,0);}}
  for(int i=0;i<c->nori;i++){const OrificeCfg*o=&c->ori[i];Vol*a=&e->v[o->a+1],*b=&e->v[o->b+1];
    if(shaft&&o->stage>=0){turbine_step(e,o,a,b);continue;}double Ta=vol_T(a),Tb=vol_T(b);
    double f=flow(o->CdA,vol_p(a),Ta,vol_p(b),Tb,a->g),T=f>0?Ta*o->Tratio:Tb,y=f>0?a->Y/a->m:b->Y/b->m,h=f*a->g*RG/(a->g-1)*T;
    a->dm-=f;a->dE-=h;a->dY-=f*y;b->dm+=f;b->dE+=h;b->dY+=f*y;double z=f*(f>0?a->X/a->m:b->X/b->m);a->dX-=z;b->dX+=z;}
  /* cylinders */
  e->Tgas=0;e->Je=c->J+e->a.J;double pm=0,T1,T2;
  if(c->kind==KIND_ROTARY)apex_leak(e);
  for(int i=0;i<e->nc;i++){if(c->kind==KIND_TWO)cylinder_two(e,i,dth,dt);else cylinder(e,i,dth,dt,&T1,&T2);pm+=e->cy[i].pmaxLast;}
  if(c->kind==KIND_ROTARY)for(int k=0;k<c->ngrp;k++){double*q=e->pf[k];pipe_port(N,2*k,1,q[0],q[1],q[2],0);pipe_port(N,2*k+1,0,q[3],q[4],q[5],q[6]);for(int j=0;j<7;j++)q[j]=0;}
  for(int i=0;i<c->ntap;i++)tap_write(N,2*c->ngrp+c->tapPipe[i],e->tap[i],&e->v[1+c->nvol+i]);
  net_step(N);for(int i=0;i<c->npipe;i++)if(c->pipe[i].wool>0)pipe_wool(N,2*c->ngrp+i);
  for(int i=0;i<=c->nvol;i++)vol_step(&e->v[i],dt);if(shaft)air_finish(e);
  after_exhaust(e);heat_step(e);
  /* crank */
  double w=e->w,Vt=e->g.Vd*e->nc;
  e->fmep=fmep_bar(c->fm*e->h.fric,pm/e->nc/1e5,2*c->S*m_abs(w)/(2*PI));
  double Tf=e->fmep*1e5*Vt/(2*PI*c->cycRev);
  double wfree=c->stRpm*PI/30;e->Tstart=0;
  if(e->k.starter&&w<wfree){e->Tstart=c->stT*(1-dmax(w,0)/wfree);e->Je+=STARTER_J*c->stT;}   /* one-way clutch: only pushes */
  /* the dyno takes hold once the engine runs and lets go when it is switched off */
  if(e->k.mode==MODE_DYNO&&(!e->k.managed||(e->k.ignition&&!e->u.autoStart&&w>0))){double er=w-e->k.target*PI/30;e->dynoI+=c->J*DYNO_BW*DYNO_BW*er*dt;e->Tload=2*c->J*DYNO_BW*er+e->dynoI;}
  else{e->dynoI=0;e->Tload=e->k.mode==MODE_CAR?car_step(&e->car,c,&e->k,&e->u,w,c->J,dt):0;}
  if(e->k.mode!=MODE_FIXED)e->w=crank_step(w,e->Tgas+e->Tstart-e->Tload-e->a.Tq,Tf,e->Je,dt);
  t->Wfric+=Tf*m_abs(w)*dt;t->Wsc+=e->a.Tq*w*dt;t->t+=dt;t->deg+=m_abs(dth);e->steps++;
  double th=e->th+dth;if(th>=720){th-=720;engine_stats(e,&e->last,t,&e->s);e->last=*t;}
  e->th=th<0?th+720:th;
}

void engine_stats(const Engine*e,const Totals*a,const Totals*b,Stats*s){
  const Cfg*c=&e->c;double cyc=(b->deg-a->deg)/c->cycDeg,T=b->t-a->t,Vt=e->g.Vd*e->nc;if(cyc<=0||T<=0)return;
  double fuel=b->fuel-a->fuel,n=b->npmax-a->npmax;
  s->rpm=cyc*c->cycRev*60/T;s->imep=(b->W-a->W)/cyc/Vt/1e5;s->pmep=(b->Wpump-a->Wpump)/cyc/Vt/1e5;
  s->pmax=n>0?(b->pmax-a->pmax)/n/1e5:0;s->fmep=(b->Wfric-a->Wfric)/cyc/Vt/1e5;s->drive=(b->Wsc-a->Wsc)/T;s->bmep=s->imep-s->fmep-(b->Wsc-a->Wsc)/cyc/Vt/1e5;
  s->torque=s->bmep*1e5*Vt/(2*PI*c->cycRev);s->power=s->torque*s->rpm*PI/30;s->ve=(b->air-a->air)/cyc/(PATM/RG/TATM*Vt);
  s->texh=(b->Tex-a->Tex)/dmax(b->mex-a->mex,1e-9);s->fuelRate=fuel/T;
  s->bsfc=s->power>100&&fuel>0?fuel/T*3.6e9/s->power:0;s->bte=s->power>0&&fuel>0?100*s->power/(fuel/T*c->LHV):0;
  s->heat=fuel>0?100*(b->Q-a->Q)/(fuel*c->LHV):0;s->map=vol_p(&e->v[0]);
  double r=0;for(int i=0;i<e->nc;i++)r+=e->cy[i].resid;s->resid=r/e->nc;{long k=b->nlam-a->nlam;s->afr=c->diesel?e->u.afr/dmax(e->u.load,0.02):k>0?(b->lam-a->lam)/k*c->AFRstoich:e->u.afr;}
  {double m=0;for(int i=0;i<e->nc;i++)m=dmax(m,dmax(e->cy[i].knLast,e->cy[i].knock?1:0));s->knock=c->diesel?0:m;}
}

double engine_mass(const Engine*e){double M=net_mass(&e->N);
  for(int i=0;i<=e->c.nvol;i++)M+=e->v[i].m;for(int i=0;i<e->nc;i++)M+=e->cy[i].m+e->cs[i].m;for(int i=0;i<e->c.nch;i++)M+=e->a.ch[i].m;return M;}
