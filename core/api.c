/* api.c - what the WASM module exports. One engine plus one standby slot, no allocation. */
#include "sound.h"
#include "gas.h"
#define EXPORT(n) __attribute__((export_name(#n))) n
#define MAXBLOCK 512
#define FADE_S   0.02          /* s  fade on every start, stop and preset change */
#define T_START  480.0        /* K  exhaust metal of a warm engine that was switched off a few minutes ago */
#define FLAME_T  850.0        /* K  unburned fuel that leaves the tailpipe hotter than this catches fire in the fresh air outside. One hot pulse also lights the fuel of the pulses next to it */
#define FLAME_X  0.25         /* -  fuel in that gas, as a share of what its mass of air could burn, for a full flame */
#define HB       47           /* most taps of the filter in front of the output, 16 per step of oversampling less one */
static Engine E;static Sound S;static Cfg C;
static double cfgBuf[1024];static float lay[NLAY][MAXBLOCK];
static double hist[NLAY][2*HB],hb[HB];static int hpos;
static int over=1,up=1,phase,taps=31,   /* steps per sample, or samples per step */
  ready,still;static double fade,fadeTo,outFs=48000;

enum{SN_RPM,SN_CYCRPM,SN_TORQUE,SN_POWER,SN_IMEP,SN_PMEP,SN_FMEP,SN_BMEP,SN_VE,SN_PMAX,SN_TEXH,SN_BSFC,SN_BTE,SN_MAP,SN_FUEL,SN_RESID,SN_LAMBDA,
  SN_ANGLE,SN_STATE,SN_LOAD,SN_CA50,SN_BOOST,SN_TIME,SN_CUT,
  SN_DEG,SN_HEAT,SN_SPARK,SN_BURN,SN_CAM,SN_PLATE,
  SN_TARGET,SN_GATE,SN_SHAFT,SN_SHAFT2,SN_CEFF,SN_CFLOW,SN_PRATIO,SN_RELIEF,SN_DRIVE,SN_BYPASS,SN_ON2,
  SN_KNOCK,SN_NKNOCK,SN_KRET,SN_KSEV,SN_COOL,SN_OIL,SN_METAL,SN_COLD,SN_TRIM,SN_CLOSED,SN_AFTER,SN_UNBURNT,SN_FLAME,SN_FLAME2,SN_MISS,SN_STUNT,SN_SPEED,SN_GEAR,SN_CLUTCH,SN_TRAVEL,SN_PULL,SN_RUN,SN_T100,SN_FLAP,SN_CYLP,SN_COUNT=SN_CYLP+MAXCYL};
static double snap[SN_COUNT];
/* The last full cycle by crank angle, for slow motion and graphs. The current instant would not match a slowed-down crank (spec 8.2). */
#define TAB_DEG   720          /* rows for the cylinders, 1 degree each */
#define TAB_PIPE  90           /* rows for the pipes, 8 degrees each */
enum{TF_P,TF_T,TF_BURN,TF_Y,TF_IN,TF_EX,TF_COUNT};             /* Pa, K, burned share of this cycle's fuel, burned gas share, kg/s in and out */
static float cycTab[TAB_DEG][MAXCYL][TF_COUNT],pipeTab[TAB_PIPE][MAXCELL],volTab[TAB_PIPE][MAXVOL];
static int tabRow;static double turned;                        /* turned = signed crank travel in degrees since load */
static void record(void){
  turned+=E.dth/C.turn;int row=(int)E.th;if(row>719)row=719;if(row==tabRow)return;
  int back=E.dth<0,n=back?1:row-tabRow;if(n<0)n+=TAB_DEG;if(n>90)n=1;
  for(;n>0;n--){int r=row-n+1;if(r<0)r+=TAB_DEG;
    for(int i=0;i<E.nc;i++){const Cyl*y=&E.cy[i];float*f=cycTab[r][i];
      f[TF_P]=(float)(y->p+y->ring);f[TF_T]=(float)y->T;f[TF_BURN]=(float)(y->mf>0&&y->burn?y->xb:0);f[TF_Y]=(float)(y->Y/y->m);f[TF_IN]=(float)y->flowI;f[TF_EX]=(float)y->flowE;}
    if(C.kind==KIND_TWO){const Case*k=&E.cs[0];float*f=cycTab[r][E.nc];f[TF_P]=(float)k->p;f[TF_T]=(float)k->T;f[TF_BURN]=(float)k->x;f[TF_Y]=(float)k->valve;f[TF_IN]=(float)k->flowR;}}   /* the crankcase, its reed and the exhaust valve in the next free column */
  if(row/8!=tabRow/8){float*q=pipeTab[row/8];const PipeNet*N=&E.N;
    for(int i=0;i<N->nc;i++){real u=N->m[i]/N->r[i];q[i]=(float)((N->g[i]-1)*(N->E[i]-(real)0.5*N->m[i]*u));}
    for(int i=0;i<=C.nvol;i++)volTab[row/8][i]=(float)vol_p(&E.v[i]);}
  tabRow=row;}

double*EXPORT(cfg_buffer)(void){return cfgBuf;}
float*EXPORT(layers)(void){return lay[0];}
double*EXPORT(snapshot)(void){return snap;}
int EXPORT(layer_count)(void){return NLAY;}
int EXPORT(layer_stride)(void){return MAXBLOCK;}
int EXPORT(snapshot_size)(void){return SN_COUNT;}
float*EXPORT(cycle_table)(void){return cycTab[0][0];}
float*EXPORT(pipe_table)(void){return pipeTab[0];}
float*EXPORT(volume_table)(void){return volTab[0];}
int EXPORT(cells)(void){return E.N.nc;}
/* Pipe i in the pipe table: first cell and number of cells. 2k = intake runner of cylinder k, 2k+1 = its header, then the exhaust pipes in preset order */
int EXPORT(pipe_start)(int i){return i<E.N.np?E.N.p[i].s:-1;}
int EXPORT(pipe_cells)(int i){return i<E.N.np?E.N.p[i].n:0;}
/* what the physics uses, so the drawing can be checked against it */
double EXPORT(cyl_volume)(double deg){double V,a,b,c;geo_eval(&E.g,deg,&V,&a,&b,&c);return V;}
/* valve lift in m. Engines with ports: open area in m2, every extra port open */
double EXPORT(lift)(double deg,int exhaust,int cam){double o;if(C.kind==KIND_ROTARY)return port_area(&C,deg,1e6,exhaust,&o);if(C.kind==KIND_TWO)return port_two(&E,deg,exhaust);const CamCfg*c=&C.cam[cam];
  return exhaust?valve_lift(wrap720(deg-180+c->evo)/(c->evo+180+c->evc),c->Le):valve_lift(wrap720(deg-360+c->ivo)/(c->ivo+180+c->ivc),c->Li);}
/* exact averages over the cycles since mark, for steady dyno points: put them into the snapshot */
static Totals marked;
void EXPORT(mark)(void){marked=E.tot;}
void EXPORT(average)(void){engine_stats(&E,&marked,&E.tot,&E.s);}
/* fill the plenum with boost pressure, as the reference bench does */
void EXPORT(fill_plenum)(void){double p=PATM*(1+(E.k.fixedBoost||C.nstage?cfg_boost(&C,engine_rpm(&E)):0));E.v[0].m=p*C.Vpl/RG/C.Tint;E.v[0].E=p*C.Vpl/(E.v[0].g-1);E.v[0].Y=0;
  if(!E.k.fixedBoost)air_prime(&E);}

/* n = numbers in cfg_buffer. quality -1: 24 kHz and 85 mm cells for slow devices, 0: 48 kHz and 50 mm, 1: 96 kHz and 25 mm. Two-strokes: 144 kHz and 17 mm, on slow devices 96 kHz and 25 mm. Keeps the controls.
 * keep = 1 also keeps the crank speed and the ECU state, for a change of quality while the engine runs. */
int EXPORT(load)(int n,double sampleRate,int quality,int keep){
  static Cfg before;before=C;int err=cfg_parse(&C,cfgBuf,n);if(err)return err;
  Controls k=E.k;Ecu u=E.u;double w=E.w;int had=ready;over=quality>0?2:1;up=1;phase=0;outFs=sampleRate;
  double cell=quality>0?0.025:(quality<0?0.085:0.05)*48000/sampleRate;
  if(C.kind==KIND_TWO){over=quality<0?2:3;cell=0.05/over*48000/sampleRate;}   /* a tuned pipe needs a fine grid, and one cylinder is cheap */
  else if(quality<0)up=2;
  taps=over>2?47:31;
  Heat h=E.h;Vol pl=E.v[0];Air air=E.a;Car car=E.car;engine_init(&E,&C,sampleRate*over/up,cell);
  if(had&&keep){if(w>0)engine_carry(&E,&before,&pl,&air);E.w=w;E.u=u;E.h=h;if(car.gear<=C.ngear)E.car=car;E.h.Q0=E.h.W0=E.h.t=E.h.burning=0;}if(had)E.k=k;else E.k=(Controls){.managed=1,.variation=1,.mode=MODE_FREE,.target=3000,.knock=KNOCK_GUARD,.warmRate=1,.autoShift=1,.gear=1};if(!keep){E.k.gear=1;E.k.brake=0;}
  if(!keep)heat_set(&E,T_WARM,T_START);heat_walls(&E);
  /* A real engine has stood still for a while. Here cylinders, volumes and pipes start at different temperatures and need about a second
   * to even out, which sets off a faint ripple. Start the pipe gas at wall temperature and stay silent until the crank first moves. */
  if(!keep){for(int i=0;i<=E.N.nc;i++){E.N.r[i]=(real)(PATM/RG)/E.N.Tw[i];E.N.Y[i]=E.N.Y[i]>0?E.N.r[i]:0;}
    fade=0;}still=!keep||w==0;
  tabRow=0;turned=0;__builtin_memset(cycTab,0,sizeof cycTab);__builtin_memset(pipeTab,0,sizeof pipeTab);__builtin_memset(volTab,0,sizeof volTab);
  sound_init(&S,&E);__builtin_memset(hist,0,sizeof hist);
  double sum=0;hpos=0;for(int i=0;i<taps;i++){int j=i-taps/2;double w=0.42+0.5*m_cos(2*PI*j/(taps+1))+0.08*m_cos(4*PI*j/(taps+1));const int q=over*up;   /* windowed sinc */
    hb[i]=(j==0?1.0/q:j%q?m_sin(PI*j/q)/(PI*j):0)*w;sum+=hb[i];}
  for(int i=0;i<taps;i++)hb[i]*=up/sum;
  ready=1;return 0;}
/* spin the engine to a speed at once, for tests and for joining a dyno run */
void EXPORT(set_speed)(double rpm){E.w=rpm*PI/30;}
/* id: 0 ignition, 1 starter, 2 mode, 3 variation, 4 pedal, 5 target rpm, 6 managed, 7 relief valve type, 8 fixed boost, 9 light rotors,
 * 10 knock (0 none, 1 without protection, 2 with knock control), 11 limiter, 12 pops 0..2, 13 anti-lag, 14 extra ignition advance deg, 15 launch rpm, 16 warm-up speed,
 * 17 temperature of the whole engine K, 18 to 21 fuel: octane, J/kg, air to fuel ratio, evaporation heat J/kg, 22 exhaust metal K, 23 pilot injection,
 * 24 gear, 25 shifts by itself, 26 brake 0..1, 27 slope, 28 exhaust valve: 0 by itself 1 open 2 shut */
void EXPORT(control)(int id,double x){switch(id){
  case 0:E.k.ignition=x!=0;break;case 1:if(x!=0)E.u.autoStart=1;else E.u.autoStart=0;break;
  case 2:if(E.k.mode!=(int)x){E.dynoI=0;if((int)x==MODE_CAR)car_init(&E.car,&C);}E.k.mode=(int)x;break;case 3:E.k.variation=x!=0;break;case 4:E.k.pedal=x;break;case 5:E.k.target=x;break;case 6:E.k.managed=x!=0;break;case 7:E.c.relief=C.relief=(int)x;break;case 8:E.k.fixedBoost=x!=0;break;case 9:E.k.quick=x!=0;break;
  case 10:E.k.knock=(int)x;break;case 11:E.k.limiter=(int)x;break;case 12:E.k.pops=(int)x;break;case 13:E.k.antilag=x!=0;break;case 14:E.k.advance=x*C.turn;break;case 15:E.k.launch=x;break;case 16:E.k.warmRate=x;break;
  case 17:heat_set(&E,x,x>340?dmax(E.h.Tm,T_START):x);heat_walls(&E);break;case 18:E.c.octane=C.octane=x;engine_fuel(&E);break;case 19:E.c.LHV=C.LHV=x;break;
  case 20:{double l=C.AFR/C.AFRstoich;E.c.AFRstoich=C.AFRstoich=x;E.c.AFR=C.AFR=l*x;}break;case 21:E.c.latent=C.latent=x;break;case 22:heat_set(&E,E.h.Tc,x);heat_walls(&E);break;case 23:E.k.noPilot=x==0;break;
  case 24:E.k.gear=(int)x;break;case 25:E.k.autoShift=x!=0;if(x==0)E.k.gear=E.car.want;break;case 26:E.k.brake=x;break;case 27:E.k.slope=x;break;case 28:E.k.flap=(int)x;break;}}
void EXPORT(tune)(int i,double v){sound_tune(i,v);}
double EXPORT(tuned)(int i){return sound_tuned(i);}
void EXPORT(set_fade)(double to,int now){fadeTo=to;if(now)fade=to;}
double EXPORT(get_fade)(void){return fade;}

void EXPORT(render)(int n){
  if(n>MAXBLOCK)n=MAXBLOCK;double x[NLAY];
  if(!ready){__builtin_memset(lay,0,sizeof lay);return;}
  for(int i=0;i<n;i++){
    double st=1/(FADE_S*outFs);if(E.w!=0)still=0;if(!still)fade=fadeTo>fade?dmin(fade+st,fadeTo):dmax(fade-st,fadeTo);
    double g=fade*fade*(3-2*fade);
    if(up>1){                                                  /* one step for two samples: the filter fills in the one between */
      if(!phase){engine_step(&E);record();sound_step(&S,&E,x);hpos=hpos==0?taps-1:hpos-1;for(int l=0;l<NLAY;l++)hist[l][hpos]=hist[l][hpos+taps]=x[l];}
      for(int l=0;l<NLAY;l++){double y=0;for(int j=0;2*j+phase<taps;j++)y+=hb[2*j+phase]*hist[l][hpos+j];lay[l][i]=(float)(g*y);}phase^=1;}
    else if(over==1){engine_step(&E);record();sound_step(&S,&E,x);for(int l=0;l<NLAY;l++)lay[l][i]=(float)(g*x[l]);}
    else{for(int o=0;o<over;o++){engine_step(&E);record();sound_step(&S,&E,x);hpos=hpos==0?taps-1:hpos-1;for(int l=0;l<NLAY;l++)hist[l][hpos]=hist[l][hpos+taps]=x[l];}
      for(int l=0;l<NLAY;l++){double y=0;for(int j=0;j<taps;j++)y+=hb[j]*hist[l][hpos+j];lay[l][i]=(float)(g*y);}}}
  const Stats*s=&E.s;int moving=E.w!=0;
  snap[SN_RPM]=E.u.rpmSlow;snap[SN_CYCRPM]=moving?s->rpm:0;snap[SN_TORQUE]=moving?s->torque:0;snap[SN_POWER]=moving?s->power:0;snap[SN_IMEP]=s->imep;snap[SN_PMEP]=s->pmep;
  snap[SN_FMEP]=s->fmep;snap[SN_BMEP]=s->bmep;snap[SN_VE]=s->ve;snap[SN_PMAX]=s->pmax;snap[SN_TEXH]=s->texh;snap[SN_BSFC]=s->bsfc;snap[SN_BTE]=s->bte;
  snap[SN_MAP]=vol_p(&E.v[0]);snap[SN_FUEL]=E.u.fuel?s->fuelRate:0;snap[SN_RESID]=s->resid;snap[SN_LAMBDA]=s->afr/C.AFRstoich;snap[SN_ANGLE]=E.th;
  snap[SN_STATE]=!E.k.ignition?(moving?1:0):E.u.autoStart?2:(moving?3:4);   /* 0 off, 1 running down, 2 cranking, 3 running, 4 stalled */
  snap[SN_LOAD]=E.u.load;snap[SN_CA50]=(C.ca50+E.u.dca50-E.k.advance)/C.turn;snap[SN_BOOST]=C.nstage&&!E.k.fixedBoost?E.a.pf:E.boost;snap[SN_TIME]=E.tot.t;snap[SN_CUT]=E.u.cut?1:E.u.dfco?2:0;
  snap[SN_DEG]=turned;snap[SN_HEAT]=s->heat;snap[SN_SPARK]=-(C.diesel&&C.injTime>0&&E.cy[0].mp>0?E.cy[0].late:E.cy[0].th0)/C.turn;snap[SN_BURN]=E.cy[0].dur/C.turn;snap[SN_CAM]=E.cy[0].cam;snap[SN_PLATE]=E.u.plate;
  {const Air*a=&E.a;int nt=C.nstage;snap[SN_TARGET]=a->target>9?0:a->target;snap[SN_GATE]=a->gate;snap[SN_SHAFT]=nt?a->st[0].w*30/PI:0;snap[SN_SHAFT2]=nt>1?a->st[1].w*30/PI:0;
    /* the page shows calm numbers: flow and efficiency are averaged over about 60 ms, a surging compressor still shows */
    static double ce,cf;double k=dmin(1,n/(0.06*outFs)),ef=0;if(nt)ef=a->st[0].eta;ce+=k*(ef-ce);cf+=k*((nt?a->st[0].m:0)-cf);
    snap[SN_CEFF]=ce;snap[SN_CFLOW]=cf;snap[SN_PRATIO]=nt?a->st[0].pr:1;snap[SN_RELIEF]=a->relief;snap[SN_DRIVE]=s->drive;snap[SN_BYPASS]=nt?a->st[0].bypass:0;snap[SN_ON2]=nt>1?a->st[1].on:0;}
  {const Heat*h=&E.h;double r=0;for(int i=0;i<E.nc;i++)if(E.k.knock==KNOCK_GUARD)r+=E.cy[i].ret/E.nc;
    snap[SN_KNOCK]=s->knock;snap[SN_NKNOCK]=(double)E.tot.nknock;snap[SN_KRET]=r/C.turn;snap[SN_KSEV]=E.sev;snap[SN_COOL]=h->Tc;snap[SN_OIL]=h->To;snap[SN_METAL]=h->Tm;snap[SN_COLD]=h->cold;
    snap[SN_TRIM]=E.u.trim;snap[SN_CLOSED]=E.u.closed;snap[SN_AFTER]=h->power;snap[SN_MISS]=(double)E.tot.nmiss;snap[SN_STUNT]=E.u.alag?2:E.u.late?1:0;
    static double ft[2],fx[2],fl[2],un,m0,f0;double k=1-dmin(1,n/(0.05*outFs));for(int o=0;o<2;o++){double T=0,X=0;
      for(int i=C.npipe-1;i>=0;i--)if(C.pipe[i].to==END_OUTLET&&C.pipe[i].toIx==o){double w[4];int j=end_cell(&E.N.p[2*C.ngrp+i],1);pipe_prim(&E.N,j,w);T=w[2]/w[0]/RG;X=E.N.X[j]/w[0]*C.AFRstoich;}
      ft[o]=T>ft[o]?T:T+(ft[o]-T)*k;fx[o]=dmax(X,fx[o]*k);fl[o]=clampd((ft[o]-FLAME_T)/100,0,1)*clampd(fx[o]/FLAME_X,0,1);}
    double dm=h->mOut-m0,df=E.tot.fuel-f0;m0=h->mOut;f0=E.tot.fuel;if(dm<0||df<0)dm=df=0;static double am,af;double q=dmin(1,n/(0.5*outFs));am+=q*(dm-am);af+=q*(df-af);un=af>1e-12?am/af:0;
    snap[SN_UNBURNT]=clampd(un,0,1);snap[SN_FLAME]=fl[0];snap[SN_FLAME2]=fl[1];}
  {const Car*q=&E.car;const int on=E.k.mode==MODE_CAR;snap[SN_SPEED]=on?q->v:0;snap[SN_GEAR]=on?(q->phase==SHIFT_OPEN?q->want:q->gear):0;snap[SN_CLUTCH]=on?q->grip:0;snap[SN_TRAVEL]=on?q->dist:0;snap[SN_PULL]=on?q->acc:0;snap[SN_RUN]=on?q->tRun:0;snap[SN_T100]=on?q->t100:0;snap[SN_FLAP]=E.flap;}
  for(int i=0;i<MAXCYL;i++)snap[SN_CYLP+i]=i<E.nc?E.cy[i].p:0;}

/* freestanding build: the compiler may still ask for these */
#ifdef __wasm__
void*memset(void*d,int v,unsigned long n){unsigned char*p=d;while(n--)*p++=(unsigned char)v;return d;}
void*memcpy(void*restrict d,const void*restrict s,unsigned long n){unsigned char*p=d;const unsigned char*q=s;while(n--)*p++=*q++;return d;}
#endif
