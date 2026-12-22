#include "engine.h"
#include "gas.h"
#include "combustion.h"
#define THROTTLE_CD 0.85      /* -  discharge coefficient of the throttle bore */
#define CRANKCASE_T 340.0     /* K */
#define DYNO_BW     6.0       /* rad/s  bandwidth of the dyno speed controller, slow enough to leave the firing pulses alone */
#define BOOST_LAG   0.35      /* s  interim boost lag, replaced by a real turbo shaft in milestone 8 */
#define STARTER_J   0.0012    /* kg m2 per Nm of stall torque: the starter armature seen through its gears. It carries the engine over compression */
#define GAMMA_IN    1.4       /* -  intake pipes and plenum */
#define GAMMA_EX    1.33      /* -  exhaust pipes */
#define WALL_IN 330.0         /* K  intake runner wall */
#define WALL_HEADER 850.0     /* K  header wall */

void engine_init(Engine*e,const Cfg*cfg,double fs,double dx){
  __builtin_memset(e,0,sizeof*e);e->c=*cfg;const Cfg*c=&e->c;
  e->fs=fs;e->dt=1/fs;e->nc=c->ncyl;e->rng.s=1;e->k.managed=1;ecu_init(&e->u,c);
  geo_init(&e->g,c->B,c->S,c->rod,c->CR,c->pinOff);e->B02=3.26*m_pow(c->B,-0.2);
  net_init(&e->N,e->dt);
  /* pipes 2i and 2i+1 are the intake runner and header of cylinder i, the others follow */
  for(int i=0;i<c->ncyl;i++){
    net_add(&e->N,c->Lin,c->Din,dx,GAMMA_IN,WALL_IN,310,0);
    net_add(&e->N,c->Lex[i],c->Dex,dx,GAMMA_EX,WALL_HEADER,900,1);}
  for(int i=0;i<c->npipe;i++){const ExPipeCfg*p=&c->pipe[i];
    double L=p->L+c->endCorr*p->D/2*((p->from==END_OUTLET)+(p->to==END_OUTLET));
    net_add(&e->N,L,p->D,dx*p->cell,p->g,p->Tw,p->T0,p->y0);}
  vol_init(&e->v[0],c->Vpl,GAMMA_IN,c->Tint,0,PATM);
  for(int i=0;i<c->nvol;i++){const VolCfg*v=&c->vol[i];vol_init(&e->v[i+1],v->V,v->g,v->T0,v->y0,PATM);}
  e->psrc=PATM;e->Je=c->J;
  for(int i=0;i<c->ncyl;i++){Cyl*y=&e->cy[i];double a,b;y->th=wrap720(-c->fire[i]);geo_eval(&e->g,y->th,&y->V,&y->dV,&a,&b);
    y->T=400;y->p=PATM;y->m=PATM*y->V/RG/400;y->E=y->m*emix(400,0);y->pr=PATM;y->Vr=e->g.Vd+e->g.Vc;y->Tr=330;y->dur=40;y->xb=1;y->afr=c->AFR;
    y->cam=c->switchRpm>0;}
}

static void cylinder(Engine*e,int i,double dth,double dt,double*T1o,double*T2o){
  const Cfg*c=&e->c;const Geo*g=&e->g;Cyl*y=&e->cy[i];PipeNet*N=&e->N;Totals*t=&e->tot;
  const double rpm=m_abs(engine_rpm(e)),Sp=2*c->S*rpm/60,th=y->th;
  const CamCfg*cam=&c->cam[y->cam];
  double xi=wrap720(th-360+cam->ivo)/(cam->ivo+180+cam->ivc),xe=wrap720(th-180+cam->evo)/(cam->evo+180+cam->evc);
  double Li=valve_lift(xi,cam->Li),Le=valve_lift(xe,cam->Le);if(e->noValves)Li=Le=0;
  int pi=2*i,pe=2*i+1;const Pipe*in=&N->p[pi],*ex=&N->p[pe];double a[4],b[4];
  pipe_prim(N,end_cell(in,1),a);pipe_prim(N,end_cell(ex,0),b);
  double T1=a[2]/a[0]/RG,T2=b[2]/b[0]/RG,p1=a[2],p2=b[2],yc=clampd(y->Y/y->m,0,1);
  double p01=p1,T01=T1;if(a[1]>0){p01+=0.5*a[0]*a[1]*a[1];T01+=a[1]*a[1]/2/1004.5;}
  double fi=Li>0?flow(valve_area(c->ni,c->Di,Li),p01,T01,y->p,y->T,1.37):0;   /* + into the cylinder */
  double fe=Le>0?flow(valve_area(c->ne,c->De,Le),y->p,y->T,p2,T2,1.32):0;     /* + out of the cylinder */
  double fl=c->leak>0?flow(c->leak,y->p,y->T,PATM,CRANKCASE_T,1.35):0;           /* ring gaps, + out */
  double hc=emix(y->T,yc)+RG*y->T,hi=hc,yi=yc,he=hc,ye=yc,hl=hc,yl=yc;
  if(fi>0){hi=emix(T01,a[3])+RG*T01;yi=a[3];}
  if(fe<0){he=emix(T2,b[3])+RG*T2;ye=b[3];}
  if(fl<0){hl=emix(CRANKCASE_T,0)+RG*CRANKCASE_T;yl=0;}
  pipe_massflow(N,pi,1,fi/in->A,fi>0?T01:y->T,yi);
  pipe_massflow(N,pe,0,fe/ex->A,fe>0?y->T:T2,ye);
  y->liftI=Li;y->liftE=Le;y->flowI=fi;y->flowE=fe;

  double fr;const Ecu*u=&e->u;
  /* intake valve closes: the charge of this cycle is known, decide fuel, timing and burn length */
  if(crossed(th,dth,540+cam->ivc,&fr)){
    y->pr=y->p;y->Vr=y->V;y->Tr=y->T;y->air=y->m-y->Y;y->resid=y->Y/y->m;y->xb=0;y->afr=u->afr;
    y->mf=u->fuel?y->air/u->afr*(c->diesel?u->load:1):0;
    double d=(c->dur0+c->durN*rpm/1000)*(1+RESID_SLOW*dmax(0,y->resid-RESID_FREE)),ca=c->ca50+u->dca50;
    if(e->k.variation&&c->var>0){                              /* no two cycles burn the same */
      double full=clampd((y->air/(PATM/RG/TATM*g->Vd)-0.15)/0.6,0,1);
      if(c->diesel)full=0.5+0.5*full;                          /* always lean and hot, so steadier at idle */
      d*=dmax(0.5,1+c->var*(VAR_IDLE.dur+(VAR_FULL.dur-VAR_IDLE.dur)*full)*rng_gauss(&e->rng));
      double sc=c->var*(VAR_IDLE.ca50+(VAR_FULL.ca50-VAR_IDLE.ca50)*full);if(c->diesel)sc*=0.3;ca+=sc*rng_gauss(&e->rng);
      y->mf*=1+c->var*(VAR_IDLE.fuel+(VAR_FULL.fuel-VAR_IDLE.fuel)*full)*rng_gauss(&e->rng);}
    y->dur=d;y->th0=c->diesel?ca:ca-CA50_FRAC*d;y->burn=u->spark;
    t->fuel+=y->mf;t->air+=y->air;}
  /* heat release */
  double thc=th>360?th-720:th,dQ=0;
  if(y->mf>0&&y->burn&&dth>0&&!e->noBurn&&thc>=y->th0-1&&thc<y->th0+2.2*y->dur){
    double z=(thc+dth-y->th0)/y->dur,xb=c->diesel?wiebe_ci(z):wiebe_si(z),d=xb-y->xb;
    if(d>0){double lam=y->afr/c->AFRstoich,ec=c->diesel?EFF_CI:EFF_SI*dmin(1,lam/0.98);
      y->xb=xb;dQ=d*y->mf*c->LHV*ec;double my=c->diesel?d*y->mf*c->AFRstoich:d*y->air;
      y->Y=dmin(y->m,y->Y+my);y->m+=d*y->mf;t->massFuel+=d*y->mf;}}
  /* wall heat loss */
  double C1=(Li>0||Le>0)?6.18:2.28,C2=thc>y->th0&&thc<140&&y->mf>0?3.24e-3:0,pm=0;
  if(C2>0)pm=y->pr*m_pow(y->Vr/y->V,1.33);
  double wg=C1*Sp+C2*g->Vd*y->Tr/(y->pr*y->Vr)*dmax(0,y->p-pm),h=woschni(e->B02,y->p,y->T,wg);
  double As=2*g->Ap*1.1+PI*c->B*(y->V-g->Vc)/g->Ap,q=e->noHeat?0:h*As*(y->T-c->Tw);
  /* piston work with a predicted mid-step pressure */
  double thn=th+dth,Vn,dVn,s1,s2;geo_eval(g,thn,&Vn,&dVn,&s1,&s2);
  double dV=Vn-y->V,pmid=y->p*(1-0.5*1.35*dV/y->V)+0.5*dQ*0.33/y->V,dW=pmid*dV;
  e->Tgas+=(pmid-PATM)*0.5*(y->dV+dVn)-c->mrec*s1*s2*e->w*e->w;e->Je+=c->mrec*s1*s1;
  y->m+=dt*(fi-fe-fl);y->Y+=dt*(fi*yi-fe*ye-fl*yl);y->E+=dt*(fi*hi-fe*he-fl*hl-q)+dQ-dW;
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
  ecu_step(&e->u,c,&e->k,e->w,dt);
  if(e->k.mode==MODE_FIXED)e->w=e->k.target*PI/30;
  const double dth=e->dth=e->w*dt/DEG;
  /* air supply. Interim boost: a set pressure that follows speed and load until the turbo shaft exists (milestone 8) */
  if(c->boost>0){
    if(!e->k.managed)e->boost=cfg_boost(c,engine_rpm(e));
    else{double x=clampd((engine_rpm(e)-c->boostLo)/(c->boostHi-c->boostLo),0,1),l=c->diesel?dmin(1,e->u.load*1.15):clampd(e->k.pedal*1.15,0,1);
      e->boost+=dt/(dt+BOOST_LAG)*((c->nboost?cfg_boost(c,engine_rpm(e)):c->boost*x*x*(3-2*x))*l*(e->u.fuel?1:0)-e->boost);}}
  e->psrc=PATM*(1+e->boost);
  Vol*pl=&e->v[0];double pp=vol_p(pl),Tp=vol_T(pl);
  double Ath=PI/4*c->Dthr*c->Dthr*THROTTLE_CD*e->u.area;if(c->diesel)Ath=PI/4*c->Dthr*c->Dthr*THROTTLE_CD;
  double Ts=e->boost>0?TATM+(c->Tint-TATM)*dmin(1,e->boost/c->boost):(c->boost>0?TATM:c->Tint);
  double mt=flow(Ath,e->psrc,Ts,pp,Tp,1.4);
  pl->dm+=mt;pl->dE+=mt*1004.5*(mt>0?Ts:Tp);pl->dY+=mt>0?0:mt*pl->Y/pl->m;e->mdotIn=mt;t->massIn+=mt*dt;
  /* pipe ends at volumes and in the open */
  for(int i=0;i<e->nc;i++){pipe_volume(N,2*i,0,pl);pipe_volume(N,2*i+1,1,&e->v[c->col[i]+1]);}
  for(int o=0;o<c->nout;o++)e->mdotOut[o]=e->jet[o]=0;
  for(int i=0;i<c->npipe;i++){const ExPipeCfg*p=&c->pipe[i];int ip=2*e->nc+i;
    for(int end=0;end<2;end++){int k=end?p->to:p->from,ix=end?p->toIx:p->fromIx;
      if(k==END_VOLUME)pipe_volume(N,ip,end,&e->v[ix+1]);
      else if(k==END_OUTLET){e->velOut[ix]=pipe_reservoir(N,ip,end,PATM,TATM,0);const Pipe*q=&N->p[ip];double s=(end?1:-1)*q->A,o=s*q->f[end][0],w[4];
        pipe_prim(N,end_cell(q,end),w);e->mdotOut[ix]+=o;e->jet[ix]+=w[0]*w[1]*w[1]*q->A;t->massOut+=o*dt;}
      else pipe_massflow(N,ip,end,0,300,0);}}
  for(int i=0;i<c->nori;i++){const OrificeCfg*o=&c->ori[i];Vol*a=&e->v[o->a+1],*b=&e->v[o->b+1];double Ta=vol_T(a),Tb=vol_T(b);
    double f=flow(o->CdA,vol_p(a),Ta,vol_p(b),Tb,a->g),T=f>0?Ta*o->Tratio:Tb,y=f>0?a->Y/a->m:b->Y/b->m,h=f*a->g*RG/(a->g-1)*T;
    a->dm-=f;a->dE-=h;a->dY-=f*y;b->dm+=f;b->dE+=h;b->dY+=f*y;}
  /* cylinders */
  e->Tgas=0;e->Je=c->J;double pm=0,T1,T2;
  for(int i=0;i<e->nc;i++){cylinder(e,i,dth,dt,&T1,&T2);pm+=e->cy[i].pmaxLast;}
  net_step(N);for(int i=0;i<=c->nvol;i++)vol_step(&e->v[i],dt);
  /* crank */
  double w=e->w,Vt=e->g.Vd*e->nc;
  e->fmep=fmep_bar(c->fm,pm/e->nc/1e5,2*c->S*m_abs(w)/(2*PI));
  double Tf=e->fmep*1e5*Vt/(4*PI);
  double wfree=c->stRpm*PI/30;e->Tstart=0;
  if(e->k.starter&&w<wfree){e->Tstart=c->stT*(1-dmax(w,0)/wfree);e->Je+=STARTER_J*c->stT;}   /* one-way clutch: only pushes */
  /* the dyno takes hold once the engine runs and lets go when it is switched off */
  if(e->k.mode==MODE_DYNO&&(!e->k.managed||(e->k.ignition&&!e->u.autoStart&&w>0))){double er=w-e->k.target*PI/30;e->dynoI+=c->J*DYNO_BW*DYNO_BW*er*dt;e->Tload=2*c->J*DYNO_BW*er+e->dynoI;}
  else{e->Tload=0;e->dynoI=0;}
  if(e->k.mode!=MODE_FIXED)e->w=crank_step(w,e->Tgas+e->Tstart-e->Tload,Tf,e->Je,dt);
  t->Wfric+=Tf*m_abs(w)*dt;t->t+=dt;t->deg+=m_abs(dth);e->steps++;
  double th=e->th+dth;if(th>=720){th-=720;engine_stats(e,&e->last,t,&e->s);e->last=*t;}
  e->th=th<0?th+720:th;
}

void engine_stats(const Engine*e,const Totals*a,const Totals*b,Stats*s){
  const Cfg*c=&e->c;double cyc=(b->deg-a->deg)/720,T=b->t-a->t,Vt=e->g.Vd*e->nc;if(cyc<=0||T<=0)return;
  double fuel=b->fuel-a->fuel,n=b->npmax-a->npmax;
  s->rpm=cyc*120/T;s->imep=(b->W-a->W)/cyc/Vt/1e5;s->pmep=(b->Wpump-a->Wpump)/cyc/Vt/1e5;
  s->pmax=n>0?(b->pmax-a->pmax)/n/1e5:0;s->fmep=(b->Wfric-a->Wfric)/cyc/Vt/1e5;s->bmep=s->imep-s->fmep;
  s->torque=s->bmep*1e5*Vt/(4*PI);s->power=s->torque*s->rpm*PI/30;s->ve=(b->air-a->air)/cyc/(PATM/RG/TATM*Vt);
  s->texh=(b->Tex-a->Tex)/dmax(b->mex-a->mex,1e-9);s->fuelRate=fuel/T;
  s->bsfc=s->power>100&&fuel>0?fuel/T*3.6e9/s->power:0;s->bte=s->power>0&&fuel>0?100*s->power/(fuel/T*c->LHV):0;
  s->heat=fuel>0?100*(b->Q-a->Q)/(fuel*c->LHV):0;s->map=vol_p(&e->v[0]);
  double r=0;for(int i=0;i<e->nc;i++)r+=e->cy[i].resid;s->resid=r/e->nc;s->afr=e->u.afr*(c->diesel?1/dmax(e->u.load,0.02):1);
}

double engine_mass(const Engine*e){double M=net_mass(&e->N);
  for(int i=0;i<=e->c.nvol;i++)M+=e->v[i].m;for(int i=0;i<e->nc;i++)M+=e->cy[i].m;return M;}
