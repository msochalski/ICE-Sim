#include "sound.h"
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
}K={.steepen=4.0e-6,.jet=0.05,.jetLP=1000,.jetHP=200,.shell=6e-7,.inJet=0.02,.inLP=3500,
    .valve=0.22,.injector=0.10,.slap=4.0e-8,.comb=9.0e-12,.chain=0.025,.starter=0.12,.through=0.05,.rhoHz=250,.combSqueeze=0.4,.combGain=150};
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
  for(int o=0;o<e->c.nout;o++){s->mid[o]=-1;s->aOut[o]=1e-3;int vol=-1;
    for(int i=0;i<e->c.npipe;i++){const ExPipeCfg*p=&e->c.pipe[i];if(p->to==END_OUTLET&&p->toIx==o){s->aOut[o]=PI/4*p->D*p->D;vol=p->fromIx;s->outVol[o]=vol+1;}}
    for(int guard=0;guard<MAXEXP&&vol>=0;guard++){int up=-1;for(int i=0;i<e->c.npipe;i++)if(e->c.pipe[i].to==END_VOLUME&&e->c.pipe[i].toIx==vol)up=i;
      if(up<0)break;s->mid[o]=2*e->nc+up;vol=e->c.pipe[up].from==END_VOLUME?e->c.pipe[up].fromIx:-1;}}
}
INL double mid_flow(const Sound*s,const Engine*e,int o){const Pipe*p=&e->N.p[s->mid[o]];return p->f[1][0]*p->A;}
/* add an impulse at a position between two samples (third order Lagrange), so clicks do not jitter with the sample grid */
static void impulse(double*q,double frac,double a){
  double x=1+frac;                                             /* position in samples from now. The event was 1-frac samples ago, delayed by 2 */
  q[0]+=a*(-(x-1)*(x-2)*(x-3)/6);q[1]+=a*(x*(x-2)*(x-3)/2);q[2]+=a*(-x*(x-1)*(x-3)/2);q[3]+=a*(x*(x-1)*(x-2)/6);}
INL double fmod360(double x){return x-360*(double)(long)(x*(1/360.));}
INL double shift(double*q){double x=q[0];q[0]=q[1];q[1]=q[2];q[2]=q[3];q[3]=0;return x;}

void sound_step(Sound*s,const Engine*e,double*out){
  const Cfg*c=&e->c;const double fs=s->fs,rad=2/(4*PI);        /* breathing source over hard ground */
  for(int i=0;i<NLAY;i++)out[i]=0;
  double rpm=m_abs(engine_rpm(e)),kr=rpm/3000;
  if(!s->primed){for(int o=0;o<c->nout;o++){s->rho[o]=0.6;s->q[o]=0.6*s->aOut[o]*e->velOut[o];s->pv[o]=vol_p(&e->v[s->outVol[o]]);
      double m=s->mid[o]>=0?mid_flow(s,e,o):0;s->mean[o]=s->wp[o]=m;for(int i=0;i<WARP;i++)s->buf[o][i]=m;}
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
      double u=(m-s->mean[o])/(0.55*mp->A),want=clampd(K.steepen*u*fs,-60,60),d=clampd(want-s->adv[o],-0.6,0.6);  /* the slope limit stands for a formed shock */
      s->adv[o]+=d;s->buf[o][s->wi]=m;
      double pos=70-s->adv[o];int k=(int)pos;double f=pos-k;
#define B(j) s->buf[o][(s->wi-k-(j))&(WARP-1)]
      double y0=B(-1),y1=B(0),y2=B(1),y3=B(2),y=y1+0.5*f*(y2-y0+f*(2*y0-5*y1+4*y2-y3+f*(3*(y1-y2)+y3-y0)));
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
  double fr;const double dth=e->dth;double comb=0;
  for(int i=0;i<e->nc;i++){const Cyl*y=&e->cy[i];double th0=wrap720(y->th-dth);const CamCfg*cam=&c->cam[y->cam];
    double own=0.8+0.4*((i*7+3)%5)/4.0;                        /* no two valves or bores sound exactly alike */
    if(crossed(th0,dth,540+cam->ivc,&fr))impulse(s->pend[0],fr,K.valve*own*kr*(cam->Li/0.010));
    if(crossed(th0,dth,360+cam->evc,&fr))impulse(s->pend[0],fr,-K.valve*0.8*(1.8-own)*kr*(cam->Le/0.010));
    if(c->di&&y->mf>0){double st=c->diesel?wrap720(y->th0-7):420,len=c->diesel?rpm*0.006*(0.35+1.1*e->u.load):rpm*0.006*2.0;
      if(crossed(th0,dth,st,&fr))impulse(s->pend[1],fr,K.injector*own);
      if(crossed(th0,dth,wrap720(st+len),&fr))impulse(s->pend[1],fr,-0.7*K.injector*own);}
    if(crossed(th0,dth,9,&fr))impulse(s->pend[2],fr,K.slap*own*y->p*(c->B/0.087)*(0.4+0.6*dmin(kr,3)));
    double dp=(y->p-s->pc[i])*fs;comb+=(dp-s->dp[i])*own;s->pc[i]=y->p;s->dp[i]=dp;}
  double q,mech=0,cb=0;
  q=shift(s->pend[0]);for(int i=0;i<NVALVE;i++)mech+=reso(&s->valve[i],q);
  q=shift(s->pend[1]);for(int i=0;i<NINJ;i++)mech+=reso(&s->inj[i],q);
  q=shift(s->pend[2]);for(int i=0;i<NSLAP;i++)mech+=reso(&s->slap[i],q);
  for(int i=0;i<NBLOCK;i++)cb+=reso(&s->block[i],comb);
  double sn,cs;s->chn+=(rng_uni(&s->rng)-s->chn)*0.25;
  double mesh=c->chainTeeth*rpm/60;
  if(mesh<0.4*fs){m_sincosd(fmod360(e->th*c->chainTeeth),&sn,&cs);mech+=K.chain*dmin(kr,2.5)*kr*(0.5*sn+1.3*s->chn*(1+sn));}
  s->stLevel+=((e->Tstart>0?1:0)-s->stLevel)*(60/fs);
  if(s->stLevel>1e-3){double a,b;                              /* ring gear mesh, its second harmonic and the motor's reduction gear */
    m_sincosd(fmod360(e->th*c->ringTeeth),&sn,&cs);m_sincosd(fmod360(e->th*c->ringTeeth*2.5),&a,&b);
    mech+=K.starter*s->stLevel*(0.35*sn+0.3*2*sn*cs+0.35*a+0.25*s->chn)*(0.4+e->Tstart/c->stT);}
  out[LAY_MECH]=mech;
  /* the structure compresses the very wide range between idle and full load */
  cb*=K.comb;s->env+=(cb*cb-s->env)*(4/fs);out[LAY_COMB]=cb*K.combGain*dmin(1,rpm/150)*m_exp(-K.combSqueeze*0.5*m_log((s->env+1e-9)/(2e-5*2e-5)));
}
