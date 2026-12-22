/* api.c - what the WASM module exports. One engine plus one standby slot, no allocation. */
#include "sound.h"
#define EXPORT(n) __attribute__((export_name(#n))) n
#define MAXBLOCK 512
#define FADE_S   0.02          /* s  fade on every start, stop and preset change */
#define HB       31           /* half-band filter: 4*8-1 taps */
static Engine E;static Sound S;static Cfg C;
static double cfgBuf[1024];static float lay[NLAY][MAXBLOCK];
static double hist[NLAY][2*HB],hb[HB];static int hpos;
static int over=1,ready,still;static double fade,fadeTo,outFs=48000;

enum{SN_RPM,SN_CYCRPM,SN_TORQUE,SN_POWER,SN_IMEP,SN_PMEP,SN_FMEP,SN_BMEP,SN_VE,SN_PMAX,SN_TEXH,SN_BSFC,SN_BTE,SN_MAP,SN_FUEL,SN_RESID,SN_LAMBDA,
  SN_ANGLE,SN_STATE,SN_LOAD,SN_CA50,SN_BOOST,SN_TIME,SN_CUT,SN_CYLP,SN_COUNT=SN_CYLP+MAXCYL};
static double snap[SN_COUNT];

double*EXPORT(cfg_buffer)(void){return cfgBuf;}
float*EXPORT(layers)(void){return lay[0];}
double*EXPORT(snapshot)(void){return snap;}
int EXPORT(layer_count)(void){return NLAY;}
int EXPORT(layer_stride)(void){return MAXBLOCK;}
int EXPORT(snapshot_size)(void){return SN_COUNT;}

/* n = numbers in cfg_buffer. quality -1: 48 kHz and 85 mm cells for slow devices, 0: 48 kHz and 50 mm, 1: 96 kHz and 25 mm. Keeps the controls.
 * keep = 1 also keeps the crank speed and the ECU state, for a change of quality while the engine runs. */
int EXPORT(load)(int n,double sampleRate,int quality,int keep){
  int err=cfg_parse(&C,cfgBuf,n);if(err)return err;
  Controls k=E.k;Ecu u=E.u;double w=E.w;int had=ready;over=quality>0?2:1;outFs=sampleRate;
  engine_init(&E,&C,sampleRate*over,quality>0?0.025:(quality<0?0.085:0.05)*48000/sampleRate);
  if(had&&keep){E.w=w;E.u=u;}if(had)E.k=k;else E.k=(Controls){.managed=1,.variation=1,.mode=MODE_FREE,.target=3000};
  /* A real engine has stood still for a while. Here cylinders, volumes and pipes start at different temperatures and need about a second
   * to even out, which sets off a faint ripple. Start the pipe gas at wall temperature and stay silent until the crank first moves. */
  if(!keep){for(int i=0;i<=E.N.nc;i++){E.N.r[i]=(real)(PATM/RG)/E.N.Tw[i];E.N.Y[i]=E.N.Y[i]>0?E.N.r[i]:0;}
    fade=0;}still=!keep||w==0;
  sound_init(&S,&E);__builtin_memset(hist,0,sizeof hist);
  double sum=0;for(int i=0;i<HB;i++){int j=i-HB/2;double w=0.42+0.5*m_cos(2*PI*j/(HB+1))+0.08*m_cos(4*PI*j/(HB+1));   /* windowed sinc */
    hb[i]=(j==0?0.5:(j&1?m_sin(PI*j/2)/(PI*j):0))*w;sum+=hb[i];}
  for(int i=0;i<HB;i++)hb[i]/=sum;
  ready=1;return 0;}
/* spin the engine to a speed at once, for tests and for joining a dyno run */
void EXPORT(set_speed)(double rpm){E.w=rpm*PI/30;}
/* id: 0 ignition, 1 starter, 2 mode, 3 variation, 4 pedal, 5 target rpm, 6 managed */
void EXPORT(control)(int id,double x){switch(id){
  case 0:E.k.ignition=x!=0;break;case 1:if(x!=0)E.u.autoStart=1;else E.u.autoStart=0;break;
  case 2:if(E.k.mode!=(int)x)E.dynoI=0;E.k.mode=(int)x;break;case 3:E.k.variation=x!=0;break;case 4:E.k.pedal=x;break;case 5:E.k.target=x;break;case 6:E.k.managed=x!=0;break;}}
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
    if(over==1){engine_step(&E);sound_step(&S,&E,x);for(int l=0;l<NLAY;l++)lay[l][i]=(float)(g*x[l]);}
    else{for(int o=0;o<2;o++){engine_step(&E);sound_step(&S,&E,x);hpos=hpos==0?HB-1:hpos-1;for(int l=0;l<NLAY;l++)hist[l][hpos]=hist[l][hpos+HB]=x[l];}
      for(int l=0;l<NLAY;l++){double y=0;for(int j=0;j<HB;j++)y+=hb[j]*hist[l][hpos+j];lay[l][i]=(float)(g*y);}}}
  const Stats*s=&E.s;int moving=E.w!=0;
  snap[SN_RPM]=E.u.rpmSlow;snap[SN_CYCRPM]=moving?s->rpm:0;snap[SN_TORQUE]=moving?s->torque:0;snap[SN_POWER]=moving?s->power:0;snap[SN_IMEP]=s->imep;snap[SN_PMEP]=s->pmep;
  snap[SN_FMEP]=s->fmep;snap[SN_BMEP]=s->bmep;snap[SN_VE]=s->ve;snap[SN_PMAX]=s->pmax;snap[SN_TEXH]=s->texh;snap[SN_BSFC]=s->bsfc;snap[SN_BTE]=s->bte;
  snap[SN_MAP]=vol_p(&E.v[0]);snap[SN_FUEL]=E.u.fuel?s->fuelRate:0;snap[SN_RESID]=s->resid;snap[SN_LAMBDA]=s->afr/C.AFRstoich;snap[SN_ANGLE]=E.th;
  snap[SN_STATE]=!E.k.ignition?(moving?1:0):E.u.autoStart?2:(moving?3:4);   /* 0 off, 1 running down, 2 cranking, 3 running, 4 stalled */
  snap[SN_LOAD]=E.u.load;snap[SN_CA50]=C.ca50+E.u.dca50;snap[SN_BOOST]=E.boost;snap[SN_TIME]=E.tot.t;snap[SN_CUT]=E.u.cut?1:E.u.dfco?2:0;
  for(int i=0;i<MAXCYL;i++)snap[SN_CYLP+i]=i<E.nc?E.cy[i].p:0;}

/* freestanding build: the compiler may still ask for these */
#ifdef __wasm__
void*memset(void*d,int v,unsigned long n){unsigned char*p=d;while(n--)*p++=(unsigned char)v;return d;}
void*memcpy(void*restrict d,const void*restrict s,unsigned long n){unsigned char*p=d;const unsigned char*q=s;while(n--)*p++=*q++;return d;}
#endif
