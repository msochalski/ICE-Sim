#include "engine.h"
#include "gas.h"
#include "knock.h"
#define THROTTLE_CD 0.85      /* -  discharge coefficient of the throttle bore */
#define CRANKCASE_T 340.0     /* K */
#define DYNO_BW     25.0      /* rad/s  bandwidth of the dyno speed controller: stiff enough for 900 Nm at once, still too slow to touch the firing pulses */
#define STARTER_J   0.0012    /* kg m2 per Nm of stall torque: the starter armature seen through its gears. It carries the engine over compression */
#define GAMMA_IN    1.4       /* -  intake pipes and plenum */
#define GAMMA_EX    1.33      /* -  exhaust pipes */
#define WALL_IN 330.0         /* K  intake runner wall */
#define MISFIRE_RICH 0.6      /* -  lambda, spec 3.4: outside these limits a petrol mixture does not catch fire */
#define MISFIRE_LEAN 1.6
#define KNOCK_EVERY  4        /* steps between two looks at the knock integral, 0.08 ms. A power of two */
#define MISFIRE_RESID 0.75    /* -  nor does it with this much burned gas in it. Engines with wide cams idle above one half [T] */
#define LEAN_SLOW 1.6         /* -  longer burn per unit of lambda outside 0.82 to 1.03 [T] */
#define WALL_COOL 1.0         /* K/K  cylinder walls follow the coolant */

void engine_init(Engine*e,const Cfg*cfg,double fs,double dx){
  __builtin_memset(e,0,sizeof*e);e->c=*cfg;const Cfg*c=&e->c;
  e->fs=fs;e->dt=1/fs;e->nc=c->ncyl;e->rng.s=1;e->k.managed=1;ecu_init(&e->u,c);
  geo_init(&e->g,c->B,c->S,c->rod,c->CR,c->pinOff);e->B02=3.26*m_pow(c->B,-0.2);
  net_init(&e->N,e->dt);
  /* pipes 2i and 2i+1 are the intake runner and header of cylinder i, the others follow */
  for(int i=0;i<c->ncyl;i++){
    net_add(&e->N,c->Lin,c->Din,dx,GAMMA_IN,WALL_IN,310,0);
    net_add(&e->N,c->Lex[i],c->Dex,dx,GAMMA_EX,T_METAL,900,1);}
  for(int i=0;i<c->npipe;i++){const ExPipeCfg*p=&c->pipe[i];
    double L=p->L+c->endCorr*p->D/2*((p->from==END_OUTLET)+(p->to==END_OUTLET));
    net_add(&e->N,L,p->D,dx*p->cell,p->g,p->Tw,p->T0,p->y0);}
  vol_init(&e->v[0],c->Vpl,GAMMA_IN,c->Tint,0,PATM);
  for(int i=0;i<c->nvol;i++){const VolCfg*v=&c->vol[i];vol_init(&e->v[i+1],v->V,v->g,v->T0,v->y0,PATM);}
  air_init(&e->a,c);e->psrc=PATM;e->Je=c->J;
  for(int i=0;i<c->ncyl;i++){Cyl*y=&e->cy[i];double a,b;y->th=wrap720(-c->fire[i]);geo_eval(&e->g,y->th,&y->V,&y->dV,&a,&b);
    y->T=400;y->p=PATM;y->m=PATM*y->V/RG/400;y->E=y->m*emix(400,0);y->pr=PATM;y->Vr=e->g.Vd+e->g.Vc;y->Tr=330;y->dur=40;y->xb=1;y->afr=c->AFR;y->lam=1;y->est=PATM;
    y->cam=c->switchRpm>0;}
  e->k.warmRate=1;engine_fuel(e);heat_set(e,T_WARM,T_METAL);
}
void engine_fuel(Engine*e){e->knScale=knock_scale(e->c.octane)/e->c.holdOut;}

/* fuel for this cycle [kg]. Port injectors spray before the valve opens, so they work with an estimate of the air, and part of the fuel takes the detour over the port wall */
static double inject(Engine*e,Cyl*y,double rpm,int on){
  const Ecu*u=&e->u;double w=on?(e->c.di?y->air:y->est)/u->afr*u->trim:0;if(e->c.di)return w;
  double X=ECU.wetX+ECU.wetXcold*u->cold,tau=ECU.wetTau+ECU.wetTauCold*u->cold,ev=y->film*(1-m_exp(-120/dmax(rpm,60)/tau));
  double in=on?dmax(0,w+ECU.wetComp*((w-ev)/(1-X)-w)):0;y->film+=X*in-ev;return (1-X)*in+ev;}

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
  double xc=y->F/y->m,xf=xc,hc=emix(y->T,yc)+RG*y->T,hi=hc,yi=yc,he=hc,ye=yc,hl=hc,yl=yc;
  if(fi>0){hi=emix(T01,a[3])+RG*T01;yi=a[3];}
  if(fe<0){he=emix(T2,b[3])+RG*T2;ye=b[3];xf=N->X[end_cell(ex,0)]/b[0];}
  if(fl<0){hl=emix(CRANKCASE_T,0)+RG*CRANKCASE_T;yl=0;}
  pipe_massflow(N,pi,1,fi/in->A,fi>0?T01:y->T,yi);
  pipe_massflow(N,pe,0,fe/ex->A,fe>0?y->T:T2,ye);N->p[pe].f[0][4]=fe/ex->A*xf;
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
    if(y->F>0){y->mf+=y->F;t->fuel-=y->F;y->m-=y->F;t->massFuel-=y->F;y->F=0;}   /* fuel that came back with the burned gas gets another chance */
    double slow=1;
    if(man){double lam=y->mf>1e-9?y->air/(y->mf*c->AFRstoich):9;y->lam=lam;y->afr=lam*c->AFRstoich;
      if(burn&&y->mf>1e-9&&(lam<MISFIRE_RICH||lam>MISFIRE_LEAN||y->resid>MISFIRE_RESID)){burn=0;t->nmiss+=fuel;}
      slow+=LEAN_SLOW*(dmax(0,lam-1.03)+dmax(0,0.82-lam));if(lam<5){t->lam+=lam;t->nlam++;}}
    double d=slow*(c->dur0+c->durN*rpm/1000)*(1+RESID_SLOW*dmax(0,y->resid-RESID_FREE)),ca=c->ca50+u->dca50;
    if(man&&c->nlater)ca+=cfg_later(c,rpm)*clampd((vol_p(&e->v[0])/(PATM*(1+(c->nstage?cfg_boost(c,rpm):0)))-0.65)/0.3,0,1);   /* base map over speed and load */
    if(!c->diesel){ca-=e->k.advance;if(e->k.knock==KNOCK_GUARD){ca+=y->ret;y->ret=dmax(0,y->ret-ECU.knockBack*120/dmax(rpm,60));}else y->ret=0;}
    if(e->k.variation&&c->var>0){                              /* no two cycles burn the same */
      double full=clampd((y->air/(PATM/RG/TATM*g->Vd)-0.15)/0.6,0,1);
      if(c->diesel)full=0.5+0.5*full;                          /* always lean and hot, so steadier at idle */
      d*=dmax(0.5,1+c->var*(VAR_IDLE.dur+(VAR_FULL.dur-VAR_IDLE.dur)*full)*rng_gauss(&e->rng));
      double sc=c->var*(VAR_IDLE.ca50+(VAR_FULL.ca50-VAR_IDLE.ca50)*full);if(c->diesel)sc*=0.3;ca+=sc*rng_gauss(&e->rng);
      y->mf*=1+c->var*(VAR_IDLE.fuel+(VAR_FULL.fuel-VAR_IDLE.fuel)*full)*rng_gauss(&e->rng);}
    y->dur=d;y->th0=c->diesel?ca:ca-CA50_FRAC*d;y->burn=burn;t->fuel+=y->mf;t->air+=y->air;
    /* the gas the flame has not reached: evaporating fuel has cooled it */
    if(!c->diesel){y->lp0=m_log(y->p/PATM);y->Tu0=y->T-(c->di?EVAP_DI:EVAP_PORT)*c->latent*y->mf/(y->m*CP_CHARGE);y->kn=0;}}
  /* the flame has not reached this part yet: does it ignite by itself? */
  if(!c->diesel&&!((e->steps+i)&(KNOCK_EVERY-1))&&y->mf>0&&y->burn&&!y->knock&&!y->out&&(th>630||th<140)&&y->xb<KNOCK_XB){
    double lp=m_log(y->p/PATM),Tu=y->Tu0*m_exp(KNOCK_G*(lp-y->lp0));y->kn+=KNOCK_EVERY*dt*knock_rate(e->knScale,lp,Tu);
    if(y->kn>=1&&e->k.knock!=KNOCK_OFF){y->knock=1;double rest=1-y->xb;
      double f=knock_freq(c->B,y->T)*dt,q=m_exp(-PI*f/KNOCK_Q),dp=0.3*rest*y->mf*c->LHV*EFF_SI/y->V;   /* pressure rise if the rest burned at once */
      y->ringA=2*q*m_cos(2*PI*f);y->ringB=-q*q;y->ring=0;y->ringV=-KNOCK_RING*dp*m_sin(2*PI*f)/q;
      y->ret=dmin(ECU.knockMax,y->ret+ECU.knockStep*(0.5+1.5*rest));t->nknock++;t->knockSum+=rest;e->sev=dmax(e->sev,rest);}}
  if(y->ringA!=0){double r=y->ringA*y->ring+y->ringB*y->ringV;y->ringV=y->ring;y->ring=r;if(m_abs(r)+m_abs(y->ringV)<50)y->ring=y->ringV=y->ringA=0;}
  /* the exhaust valve opens: what has not burned by now leaves with the gas */
  if(crossed(th,dth,180-cam->evo,&fr)){y->out=1;y->knLast=y->kn;double left=(1-(y->burn?y->xb:0))*y->mf;
    if(y->mf>0&&left>0.02*y->mf&&!c->diesel){y->m+=left;y->F+=left;t->massFuel+=left;e->h.mOut+=left;e->h.burning=2;N->hasX=1;}
    if(man)u->lamS+=(clampd(y->lam,0.7,1.5)-u->lamS)*dmin(0.5,120/dmax(rpm,60)/(e->nc*ECU.lamT));}
  if(y->F>0&&y->out)after_cylinder(e,y);
  /* heat release */
  double thc=th>360?th-720:th,dQ=0;
  if(y->mf>0&&y->burn&&!y->out&&dth>0&&!e->noBurn&&thc>=y->th0-1&&(thc<y->th0+2.2*y->dur||y->knock)){
    double z=(thc+dth-y->th0)/y->dur,xb=c->diesel?wiebe_ci(z):wiebe_si(z),d=xb-y->xb;
    if(y->knock){double k=dt/KNOCK_BURN;d=dmax(d,(1-y->xb)*k/(1+k));xb=y->xb+d;}
    if(d>0){double lam=y->afr/c->AFRstoich,ec=c->diesel?EFF_CI:EFF_SI*dmin(1,lam/0.98);
      y->xb=xb;dQ=d*y->mf*c->LHV*ec;double my=c->diesel?d*y->mf*c->AFRstoich:d*y->air;
      y->Y=dmin(y->m,y->Y+my);y->m+=d*y->mf;t->massFuel+=d*y->mf;}}
  /* wall heat loss */
  double C1=(Li>0||Le>0)?6.18:2.28,C2=thc>y->th0&&thc<140&&y->mf>0?3.24e-3:0,pm=0;
  if(C2>0)pm=y->pr*m_pow(y->Vr/y->V,1.33);
  double wg=C1*Sp+C2*g->Vd*y->Tr/(y->pr*y->Vr)*dmax(0,y->p-pm),h=woschni(e->B02,y->p,y->T,wg);
  double As=2*g->Ap*1.1+PI*c->B*(y->V-g->Vc)/g->Ap,q=e->noHeat?0:h*As*(y->T-c->Tw-WALL_COOL*(e->h.Tc-T_WARM));
  /* piston work with a predicted mid-step pressure */
  double thn=th+dth,Vn,dVn,s1,s2;geo_eval(g,thn,&Vn,&dVn,&s1,&s2);
  double dV=Vn-y->V,pmid=y->p*(1-0.5*1.35*dV/y->V)+0.5*dQ*0.33/y->V,dW=pmid*dV;
  e->Tgas+=(pmid-PATM)*0.5*(y->dV+dVn)-c->mrec*s1*s2*e->w*e->w;e->Je+=c->mrec*s1*s1;
  y->m+=dt*(fi-fe-fl);y->Y+=dt*(fi*yi-fe*ye-fl*yl);y->F=dmax(0,y->F-dt*(fe*xf+dmax(0,fl)*xc-dmin(0,fi)*xc));y->E+=dt*(fi*hi-fe*he-fl*hl-q)+dQ-dW;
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
  e->u.cold=e->h.cold;e->u.Tm=e->h.Tm;e->u.boost=e->a.pf;ecu_step(&e->u,c,&e->k,e->w,dt);e->sev*=1-dt*4;
  if(e->k.mode==MODE_FIXED)e->w=e->k.target*PI/30;
  const double dth=e->dth=e->w*dt/DEG;
  /* air supply */
  Vol*pl=&e->v[0];const int shaft=c->nstage>0&&!e->k.fixedBoost;
  double Ath=PI/4*c->Dthr*c->Dthr*THROTTLE_CD*(c->diesel?1:e->u.area),demand=(c->diesel?dmin(1,e->u.load*1.15):clampd(e->k.pedal*1.15,0,1))*(e->u.fuel?1:0);
  if(shaft)air_step(e,Ath,demand);
  else{                                                        /* no compressor, or a set pressure in front of the throttle like engine_ref.c */
    e->boost=c->boost>0?cfg_boost(c,engine_rpm(e)):0;e->psrc=PATM*(1+e->boost);
    double pp=vol_p(pl),Tp=vol_T(pl),mt=flow(Ath,e->psrc,c->Tint,pp,Tp,1.4);
    pl->dm+=mt;pl->dE+=mt*1004.5*(mt>0?c->Tint:Tp);pl->dY+=mt>0?0:mt*pl->Y/pl->m;e->mdotIn=mt;t->massIn+=mt*dt;}
  /* pipe ends at volumes and in the open */
  for(int i=0;i<e->nc;i++){pipe_volume(N,2*i,0,pl);pipe_volume(N,2*i+1,1,&e->v[c->col[i]+1]);}
  for(int o=0;o<c->nout;o++)e->mdotOut[o]=e->jet[o]=0;
  for(int i=0;i<c->npipe;i++){const ExPipeCfg*p=&c->pipe[i];int ip=2*e->nc+i;
    for(int end=0;end<2;end++){int k=end?p->to:p->from,ix=end?p->toIx:p->fromIx;
      if(k==END_VOLUME)pipe_volume(N,ip,end,&e->v[ix+1]);
      else if(k==END_OUTLET){e->velOut[ix]=pipe_reservoir(N,ip,end,PATM,TATM,0);const Pipe*q=&N->p[ip];double s=(end?1:-1)*q->A,o=s*q->f[end][0],w[4];
        pipe_prim(N,end_cell(q,end),w);e->mdotOut[ix]+=o;e->jet[ix]+=w[0]*w[1]*w[1]*q->A;t->massOut+=o*dt;}
      else pipe_massflow(N,ip,end,0,300,0);}}
  for(int i=0;i<c->nori;i++){const OrificeCfg*o=&c->ori[i];Vol*a=&e->v[o->a+1],*b=&e->v[o->b+1];
    if(shaft&&o->stage>=0){turbine_step(e,o,a,b);continue;}double Ta=vol_T(a),Tb=vol_T(b);
    double f=flow(o->CdA,vol_p(a),Ta,vol_p(b),Tb,a->g),T=f>0?Ta*o->Tratio:Tb,y=f>0?a->Y/a->m:b->Y/b->m,h=f*a->g*RG/(a->g-1)*T;
    a->dm-=f;a->dE-=h;a->dY-=f*y;b->dm+=f;b->dE+=h;b->dY+=f*y;double z=f*(f>0?a->X/a->m:b->X/b->m);a->dX-=z;b->dX+=z;}
  /* cylinders */
  e->Tgas=0;e->Je=c->J+e->a.J;double pm=0,T1,T2;
  for(int i=0;i<e->nc;i++){cylinder(e,i,dth,dt,&T1,&T2);pm+=e->cy[i].pmaxLast;}
  net_step(N);for(int i=0;i<=c->nvol;i++)vol_step(&e->v[i],dt);if(shaft)air_finish(e);
  after_exhaust(e);heat_step(e);
  /* crank */
  double w=e->w,Vt=e->g.Vd*e->nc;
  e->fmep=fmep_bar(c->fm*e->h.fric,pm/e->nc/1e5,2*c->S*m_abs(w)/(2*PI));
  double Tf=e->fmep*1e5*Vt/(4*PI);
  double wfree=c->stRpm*PI/30;e->Tstart=0;
  if(e->k.starter&&w<wfree){e->Tstart=c->stT*(1-dmax(w,0)/wfree);e->Je+=STARTER_J*c->stT;}   /* one-way clutch: only pushes */
  /* the dyno takes hold once the engine runs and lets go when it is switched off */
  if(e->k.mode==MODE_DYNO&&(!e->k.managed||(e->k.ignition&&!e->u.autoStart&&w>0))){double er=w-e->k.target*PI/30;e->dynoI+=c->J*DYNO_BW*DYNO_BW*er*dt;e->Tload=2*c->J*DYNO_BW*er+e->dynoI;}
  else{e->Tload=0;e->dynoI=0;}
  if(e->k.mode!=MODE_FIXED)e->w=crank_step(w,e->Tgas+e->Tstart-e->Tload-e->a.Tq,Tf,e->Je,dt);
  t->Wfric+=Tf*m_abs(w)*dt;t->Wsc+=e->a.Tq*w*dt;t->t+=dt;t->deg+=m_abs(dth);e->steps++;
  double th=e->th+dth;if(th>=720){th-=720;engine_stats(e,&e->last,t,&e->s);e->last=*t;}
  e->th=th<0?th+720:th;
}

void engine_stats(const Engine*e,const Totals*a,const Totals*b,Stats*s){
  const Cfg*c=&e->c;double cyc=(b->deg-a->deg)/720,T=b->t-a->t,Vt=e->g.Vd*e->nc;if(cyc<=0||T<=0)return;
  double fuel=b->fuel-a->fuel,n=b->npmax-a->npmax;
  s->rpm=cyc*120/T;s->imep=(b->W-a->W)/cyc/Vt/1e5;s->pmep=(b->Wpump-a->Wpump)/cyc/Vt/1e5;
  s->pmax=n>0?(b->pmax-a->pmax)/n/1e5:0;s->fmep=(b->Wfric-a->Wfric)/cyc/Vt/1e5;s->drive=(b->Wsc-a->Wsc)/T;s->bmep=s->imep-s->fmep-(b->Wsc-a->Wsc)/cyc/Vt/1e5;
  s->torque=s->bmep*1e5*Vt/(4*PI);s->power=s->torque*s->rpm*PI/30;s->ve=(b->air-a->air)/cyc/(PATM/RG/TATM*Vt);
  s->texh=(b->Tex-a->Tex)/dmax(b->mex-a->mex,1e-9);s->fuelRate=fuel/T;
  s->bsfc=s->power>100&&fuel>0?fuel/T*3.6e9/s->power:0;s->bte=s->power>0&&fuel>0?100*s->power/(fuel/T*c->LHV):0;
  s->heat=fuel>0?100*(b->Q-a->Q)/(fuel*c->LHV):0;s->map=vol_p(&e->v[0]);
  double r=0;for(int i=0;i<e->nc;i++)r+=e->cy[i].resid;s->resid=r/e->nc;{long k=b->nlam-a->nlam;s->afr=c->diesel?e->u.afr/dmax(e->u.load,0.02):k>0?(b->lam-a->lam)/k*c->AFRstoich:e->u.afr;}
  {double m=0;for(int i=0;i<e->nc;i++)m=dmax(m,dmax(e->cy[i].knLast,e->cy[i].knock?1:0));s->knock=c->diesel?0:m;}
}

double engine_mass(const Engine*e){double M=net_mass(&e->N);
  for(int i=0;i<=e->c.nvol;i++)M+=e->v[i].m;for(int i=0;i<e->nc;i++)M+=e->cy[i].m;for(int i=0;i<e->c.nch;i++)M+=e->a.ch[i].m;return M;}
