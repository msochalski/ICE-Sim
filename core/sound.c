#include "sound.h"
#define STEEP_U  0.00194       /* s/m (gamma+1)/2/c at 600 m/s: length/(c+u) instead of its straight-line approximation, which exaggerates fast gas */
#define PIPE_T   0.0020        /* s   travel time of a weak pulse through these 1.2 m of pipe at 600 m/s */
#define WARP_S   0.0025        /* s   most that a part of a pulse can be moved forward or back by its own speed */
#define HOT_C 500.0            /* m/s  speed of sound in the gas of a muffler */
#define ROUND_HZ 9000.0        /* Hz  friction at the pipe wall rounds the front of a pulse, also a shock [T] */
#define PHI_TORN 0.036        /* -  surge line, as in turbo.c */
/* All values here are starting points for tuning by ear [T]. Levels are pascal at 1 m. */
static struct{
  double steepen;      /* s2/m   how much earlier fast gas arrives: length*(gamma+1)/2/c^2, here for 1.2 m of pipe at 600 m/s */
  double jet,jetLP,jetHP;      /* Pa per N of jet momentum flow, Hz, Hz */
  double shell;        /* Pa per (Pa/s) of pressure change in the muffler, through the modes */
  double inJet,inLP;   /* throttle hiss Pa per N, intake low-pass Hz */
  double valve,injector,slap,comb,chain,starter;
  double through;      /* -  share of the pulses in front of the muffler that passes straight through it */
  double rhoHz;        /* Hz  corner of the density low-pass at the tailpipe mouth */
  double combSqueeze,combGain;  /* -  0 keeps the full level range of the combustion noise, 1 removes it; - */
  double whistle;      /* Pa   shaft tone of a turbo at 150,000 rpm, grows with the cube of its speed */
  double rush;         /* Pa per N of air momentum at the impeller: broadband noise of the compressor */
  double flutter;      /* -    share of the flow swings at the air filter that is heard. Surge goes through here by itself */
  double chuff;        /* Pa per N of the torn flow while the compressor surges */
  double vent;         /* Pa per N of relief valve jet, vented to the open. Fed back into the intake it is muffled */
  double whine;        /* Pa per bar of pressure step at the rotor lobes of a supercharger */
  double ping;         /* Pa per Pa of ringing pressure in a knocking cylinder. This high tone goes straight through the block */
  double coldSlap;     /* -    extra piston slap of a cold engine, its pistons still have too much play */
  double reed;         /* Pa   a reed valve petal hitting its seat, per 1000/s of closing speed (1 = its full travel) */
}K={.steepen=4.0e-6,.jet=0.05,.jetLP=1000,.jetHP=200,.shell=6e-7,.inJet=0.02,.inLP=3500,
    .valve=0.22,.injector=0.10,.slap=4.0e-8,.comb=9.0e-12,.chain=0.025,.starter=0.12,.through=0.05,.rhoHz=250,.combSqueeze=0.4,.combGain=150,
    .whistle=0.06,.rush=0.010,.flutter=0.8,.chuff=0.05,.vent=0.055,.whine=0.5,.ping=6.0e-7,.coldSlap=1.6,.reed=0.05};
/* harmonics of the rotor lobe tone: a pocket opens onto the higher pressure with a small shock, so there are many. Screw rotors compress inside and are smoother */
static const double LOBE_ROOTS[4]={1,.6,.35,.2},LOBE_SCREW[4]={1,.38,.16,.07};
/* modes: Hz, Q, relative strength */
static const double SHELL_M[NSHELL][3]={{330,8,.25},{560,12,.45},{890,16,.7},{1310,20,.9},{1870,22,1},{2590,24,1},{3510,24,.9},{4730,22,.7}};
static const double VALVE_M[NVALVE][3]={{2150,9,.7},{3370,11,1},{4980,13,.8},{7200,14,.5}};
static const double INJ_M[NINJ][3]={{4300,10,.8},{6500,12,1},{9400,12,.6}};
static const double SLAP_M[NSLAP][3]={{980,7,1},{1630,8,.8},{2720,9,.5}};
static const double BLOCK_M[NBLOCK][3]={{820,6,.7},{1150,7,1},{1620,8,1},{2150,9,.8},{2900,10,.6},{3900,10,.35}};

static void reso_set(Reso*r,const double*m,double fs){
  double w=2*PI*m[0]/fs,q=m_exp(-w/(2*m[1]));__builtin_memset(r,0,sizeof*r);if(m[0]>0.45*fs)return;
  r->a1=2*q*m_cos(w);r->a2=-q*q;r->b=m_sin(w)*m[2];}           /* a unit impulse rings with amplitude m[2] */
INL double reso(Reso*r,double x){double y=r->b*x+1e-30+r->a1*r->y1+r->a2*r->y2;r->y2=r->y1;r->y1=y;return y;}

void sound_tune(int i,double v){((double*)&K)[i]=v;}
double sound_tuned(int i){return((double*)&K)[i];}

void sound_init(Sound*s,const Engine*e){
  __builtin_memset(s,0,sizeof*s);s->fs=e->fs;s->rng.s=77;
  for(int o=0;o<MAXOUT;o++)for(int i=0;i<NSHELL;i++){double m[3]={SHELL_M[i][0]*(1+0.035*o),SHELL_M[i][1],SHELL_M[i][2]};reso_set(&s->shell[o][i],m,s->fs);}
  for(int i=0;i<NVALVE;i++)reso_set(&s->valve[i],VALVE_M[i],s->fs);
  for(int i=0;i<NINJ;i++)reso_set(&s->inj[i],INJ_M[i],s->fs);
  for(int i=0;i<NSLAP;i++)reso_set(&s->slap[i],SLAP_M[i],s->fs);
  for(int i=0;i<NBLOCK;i++)reso_set(&s->block[i],BLOCK_M[i],s->fs);
  /* The volume just before each outlet drives the shell of that muffler. Walk upstream to the first pipe after the collector. */
  for(int o=0;o<e->c.nout;o++){s->mid[o]=-1;s->aOut[o]=1e-3;int vol=-1;double wool=0;
    for(int i=e->c.npipe-1;i>=0;i--){const ExPipeCfg*p=&e->c.pipe[i];if(p->to==END_OUTLET&&p->toIx==o&&!p->valve){s->aOut[o]=PI/4*p->D*p->D;vol=p->fromIx;s->outVol[o]=vol+1;wool=p->wool*p->L;}}
    for(int guard=0;guard<MAXEXP&&vol>=0;guard++){int up=-1;for(int i=0;i<e->c.npipe;i++)if(e->c.pipe[i].to==END_VOLUME&&e->c.pipe[i].toIx==vol)up=i;
      if(up<0)break;{const ExPipeCfg*w=&e->c.pipe[up];wool+=w->wool*w->L;}s->mid[o]=2*e->c.ngrp+up;vol=e->c.pipe[up].from==END_VOLUME?e->c.pipe[up].fromIx:-1;}
    /* the pulses that pass straight through lose their high notes in the wool too: half the amplitude is left where nu k^2 L/(2c) = ln 2 */
    double f=wool>0?HOT_C/(2*PI)*m_sqrt(2*HOT_C*0.693/wool):1e9;s->round[o]=1/m_sqrt(1/(ROUND_HZ*ROUND_HZ)+1/(f*f));}
}
INL double mid_flow(const Sound*s,const Engine*e,int o){const Pipe*p=&e->N.p[s->mid[o]];return p->f[1][0]*p->Ae[1];}
/* add an impulse at a position between two samples (third order Lagrange), so clicks do not jitter with the sample grid */
static void impulse(double*q,double frac,double a){
  double x=1+frac;                                             /* position in samples from now. The event was 1-frac samples ago, delayed by 2 */
  q[0]+=a*(-(x-1)*(x-2)*(x-3)/6);q[1]+=a*(x*(x-2)*(x-3)/2);q[2]+=a*(-x*(x-1)*(x-3)/2);q[3]+=a*(x*(x-1)*(x-2)/6);}
INL double fmod360(double x){return x-360*(double)(long)(x*(1/360.));}
INL double shift(double*q){double x=q[0];q[0]=q[1];q[1]=q[2];q[2]=q[3];q[3]=0;return x;}

/* turbos and superchargers. Every tone follows a rotor angle, the flutter of a surging compressor comes out of the flow itself */
static double boost_sound(Sound*s,const Engine*e){
  const Cfg*c=&e->c;const Air*a=&e->a;const double fs=s->fs;double y=0,sn,cs;
  for(int i=0;i<c->nstage;i++){const StageCfg*g=&c->st[i];const Stage*q=&a->st[i];double n=q->w/(2*PI);   /* turns per second */
    if(g->kind==ST_TURBO||g->kind==ST_CENTRIFUGAL){
      double A=PI*g->rc*g->rc*0.45,v=q->m/(1.2*A),F=m_abs(q->m*v),u=q->w*(1/15708.);
      if(n<0.45*fs){m_sincosd(360*q->ang,&sn,&cs);y+=K.whistle*u*u*u*(g->rc/0.027)*(sn+(2*n<0.45*fs?0.5*2*sn*cs:0));}
      if(g->kind==ST_CENTRIFUGAL&&4*n<0.45*fs){double x=q->ang*4;m_sincosd(360*(x-(double)(long)x),&sn,&cs);y+=0.25*K.whine*dmax(0,q->pr-1)*sn;}   /* its planetary gears */
      double r=rng_uni(&s->rng);s->tn1[i]+=(r-s->tn1[i])*0.45;s->tn2[i]+=(s->tn1[i]-s->tn2[i])*0.12;
      /* below the surge line the flow tears off the blades: that is the hoarse part of the flutter */
      double torn=q->w>3000?clampd((PHI_TORN-q->phi)/PHI_TORN,0,1.5):0;s->torn[i]+=(torn-s->torn[i])*(250/fs);
      double U=q->w*g->rc;y+=(s->tn1[i]-s->tn2[i])*(K.rush*F+K.chuff*s->torn[i]*1.2*A*U*U*0.02);
    }else{const double*h=g->kind==ST_ROOTS?LOBE_ROOTS:LOBE_SCREW;double f=n*g->lobes,step=m_abs(q->pr-1)*(c->thrFrom<=0?clampd(vol_p(&a->ch[0])/PATM,0.1,1):1)+0.04*n/200,sum=0,ang=q->ang*g->lobes;ang-=(double)(long)ang;
      s->whine[i]+=(step*q->on-s->whine[i])*(60/fs);
      for(int k=1;k<=4;k++)if(k*f<0.45*fs){double x=ang*k;x-=(double)(long)x;m_sincosd(360*x,&sn,&cs);sum+=h[k-1]*sn;}
      double r=rng_uni(&s->rng);s->tn1[i]+=(r-s->tn1[i])*0.3;s->tn2[i]+=(s->tn1[i]-s->tn2[i])*0.05;
      y+=K.whine*s->whine[i]*dmin(1,n/40)*(sum+0.25*(s->tn1[i]-s->tn2[i]))*m_sqrt(g->Vs*1000);}}
  if(c->thrFrom>0){double m=a->mdotMouth;if(!s->airOn){s->airOn=1;s->mouth=m;}   /* the open end behind the air filter breathes like any pipe mouth */
    double p=-2/(4*PI)*(m-s->mouth)*fs*K.flutter;s->mouth=m;s->mouthLp+=(p-s->mouthLp)*dmin(1,2*PI*1800/fs);y+=s->mouthLp*(c->intakeGain<0.1?0.5:1);}
  double r=rng_uni(&s->rng);s->rv1+=(r-s->rv1)*0.55;s->rv2+=(s->rv1-s->rv2)*0.1;
  s->ventF+=((c->relief==RV_VENT?1:0.12)*a->jetRelief-s->ventF)*(400/fs);y+=K.vent*s->ventF*(s->rv1-s->rv2);
  return y;}

void sound_step(Sound*s,const Engine*e,double*out){
  const Cfg*c=&e->c;const double fs=s->fs,rad=2/(4*PI);        /* breathing source over hard ground */
  for(int i=0;i<NLAY;i++)out[i]=0;
  double rpm=m_abs(engine_rpm(e)),kr=rpm/3000;
  if(!s->primed){for(int o=0;o<c->nout;o++){s->rho[o]=0.6;s->q[o]=0.6*s->aOut[o]*e->velOut[o];s->pv[o]=vol_p(&e->v[s->outVol[o]]);
      double m=s->mid[o]>=0?mid_flow(s,e,o):0;s->mean[o]=s->wp[o]=s->sm[o][0]=s->sm[o][1]=m;for(int i=0;i<WARP;i++)s->buf[o][i]=m;}
    s->mi=e->mdotIn;for(int i=0;i<e->nc;i++)s->pc[i]=e->cy[i].p;s->primed=1;}
  /* exhaust outlets */
  s->wi=(s->wi+1)&(WARP-1);
  for(int o=0;o<c->nout;o++){
    /* d(mass flow)/dt at the mouth. When the flow reverses, dense cold air follows hot gas. That jump in density moves no extra
     * air outside, so it must not be heard as a click: the density is low-passed, the gas speed is not. */
    double A=s->aOut[o],v=e->velOut[o];if(m_abs(v)>0.5)s->rho[o]+=(clampd(e->mdotOut[o]/(A*v),0.1,1.4)-s->rho[o])*(2*PI*K.rhoHz/fs);
    double q=s->rho[o]*A*v,pe=rad*(q-s->q[o])*fs;s->q[o]=q;
    /* pulses that pass straight through the muffler, steepened on their way down the long pipe */
    if(s->mid[o]>=0){const Pipe*mp=&e->N.p[s->mid[o]];double m=mid_flow(s,e,o);s->mean[o]+=(m-s->mean[o])*(8/fs);
      double u=(m-s->mean[o])/(0.55*mp->Ae[1]),lim=WARP_S*fs,want=clampd(K.steepen*u/dmax(1+STEEP_U*u,0.5)*fs,-lim,lim),d=clampd(want-s->adv[o],-0.6,0.6);  /* the slope limit stands for a formed shock */
      s->adv[o]+=d;s->buf[o][s->wi]=m;
      double pos=dmax(2,PIPE_T*fs-s->adv[o]);int k=(int)pos;double f=pos-k;
#define B(j) s->buf[o][(s->wi-k-(j))&(WARP-1)]
      double y0=B(-1),y1=B(0),y2=B(1),y3=B(2),y=y1+0.5*f*(y2-y0+f*(2*y0-5*y1+4*y2-y3+f*(3*(y1-y2)+y3-y0)));
      {double k=1-m_exp(-2*PI*s->round[o]/fs);s->sm[o][0]+=(y-s->sm[o][0])*k;y=s->sm[o][1]+=(s->sm[o][0]-s->sm[o][1])*k;}
      pe+=K.through*rad*(y-s->wp[o])*fs;s->wp[o]=y;}
    /* jet noise inside each pulse */
    double n=rng_uni(&s->rng);s->nz1[o]+=(n-s->nz1[o])*dmin(1,2*PI*K.jetLP/fs);s->nz2[o]+=(s->nz1[o]-s->nz2[o])*(2*PI*K.jetHP/fs);
    pe+=K.jet*(s->nz1[o]-s->nz2[o])*e->jet[o]*dmin(1.6,m_abs(v)/150);          /* noise power climbs steeply with gas speed */
    /* ringing muffler shell */
    double pv=vol_p(&e->v[s->outVol[o]]),dp=(pv-s->pv[o])*fs,dd=dp-s->pd[o],sh=0;s->pv[o]=pv;s->pd[o]=dp;
    for(int i=0;i<NSHELL;i++)sh+=reso(&s->shell[o][i],dd);
    out[o&1]+=pe+K.shell*sh;}
  /* intake mouth */
  {double m=e->mdotIn,p=-rad*(m-s->mi)*fs*c->intakeGain;s->mi=m;
    double Ath=PI/4*c->Dthr*c->Dthr*dmax(e->u.area,0.003),v=dmin(300,m_abs(m)/(1.15*Ath)),n=rng_uni(&s->rng);
    s->inz+=(n-s->inz)*0.3;s->ilp+=(p-s->ilp)*dmin(1,2*PI*K.inLP/fs);
    out[LAY_INTAKE]=s->ilp+K.inJet*s->inz*m_abs(m)*v;}
  /* mechanical events, all placed by crank angle */
  double fr;const double dth=e->dth;double comb=0,ping=0,slap=1+K.coldSlap*e->h.cold;
  for(int i=0;i<e->nc;i++){const Cyl*y=&e->cy[i];double th0=wrap720(y->th-dth);const CamCfg*cam=&c->cam[y->cam];
    double own=0.8+0.4*((i*7+3)%5)/4.0;                        /* no two valves or bores sound exactly alike */
    if(c->kind==KIND_FOUR&&crossed(th0,dth,540+cam->ivc,&fr))impulse(s->pend[0],fr,K.valve*own*kr*(cam->Li/0.010));
    if(c->kind==KIND_TWO){const Case*q=&e->cs[i];if(q->x<=0&&s->reedX[i]>0)impulse(s->pend[0],0.5,K.reed*dmin(3,s->reedX[i]*fs/1000));s->reedX[i]=q->x;}   /* the petal slaps onto its seat */
    if(c->kind==KIND_FOUR&&crossed(th0,dth,360+cam->evc,&fr))impulse(s->pend[0],fr,-K.valve*0.8*(1.8-own)*kr*(cam->Le/0.010));
    if(c->diesel&&c->injTime>0&&y->mf>0){double per=rpm*6/c->injRate,a[4]={y->late,y->late+y->mp*per,y->th0,y->th0+(y->mf-y->mp)*per};   /* the needle opens and closes, for the pilot too */
      for(int k=y->mp>0?0:2;k<4;k++)if(crossed(th0,dth,wrap720(a[k]),&fr))impulse(s->pend[1],fr,(k&1?-0.7:1)*(k<2?0.6:1)*K.injector*own);}
    else if(c->di&&y->mf>0){double st=c->diesel?wrap720(y->th0-7):420,len=c->diesel?rpm*0.006*(0.35+1.1*e->u.load):rpm*0.006*2.0;
      if(crossed(th0,dth,st,&fr))impulse(s->pend[1],fr,K.injector*own);
      if(crossed(th0,dth,wrap720(st+len),&fr))impulse(s->pend[1],fr,-0.7*K.injector*own);}
    if(c->kind!=KIND_ROTARY&&crossed(th0,dth,9,&fr))impulse(s->pend[2],fr,K.slap*slap*own*y->p*(c->B/0.087)*(0.4+0.6*dmin(kr,3)));
    ping+=y->ring*own;double dp=(y->p-s->pc[i])*fs;comb+=(dp-s->dp[i])*own;s->pc[i]=y->p;s->dp[i]=dp;}
  double q,mech=0,cb=0;
  q=shift(s->pend[0]);for(int i=0;i<NVALVE;i++)mech+=reso(&s->valve[i],q);
  q=shift(s->pend[1]);for(int i=0;i<NINJ;i++)mech+=reso(&s->inj[i],q);
  q=shift(s->pend[2]);for(int i=0;i<NSLAP;i++)mech+=reso(&s->slap[i],q);
  for(int i=0;i<NBLOCK;i++)cb+=reso(&s->block[i],comb);
  double sn,cs;s->chn+=(rng_uni(&s->rng)-s->chn)*0.25;
  double mesh=c->chainTeeth*rpm/60;
  if(mesh<0.4*fs){m_sincosd(fmod360(e->th/c->turn*c->chainTeeth),&sn,&cs);mech+=K.chain*dmin(kr,2.5)*kr*(0.5*sn+1.3*s->chn*(1+sn));}
  s->stLevel+=((e->Tstart>0?1:0)-s->stLevel)*(60/fs);
  if(s->stLevel>1e-3){double a,b;                              /* ring gear mesh, its second harmonic and the motor's reduction gear */
    m_sincosd(fmod360(e->th/c->turn*c->ringTeeth),&sn,&cs);m_sincosd(fmod360(e->th/c->turn*c->ringTeeth*2.5),&a,&b);
    mech+=K.starter*s->stLevel*(0.35*sn+0.3*2*sn*cs+0.35*a+0.25*s->chn)*(0.4+e->Tstart/c->stT);}
  out[LAY_MECH]=mech;
  if(c->nstage&&!e->k.fixedBoost)out[LAY_TURBO]=boost_sound(s,e);
  /* the structure compresses the very wide range between idle and full load */
  cb*=K.comb;s->env+=(cb*cb-s->env)*(4/fs);out[LAY_COMB]=cb*K.combGain*dmin(1,rpm/150)*m_exp(-K.combSqueeze*0.5*m_log((s->env+1e-9)/(2e-5*2e-5)))+K.ping*ping;
}
