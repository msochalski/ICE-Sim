/* test.c - native physics tests, numbered as in section 12 of the spec.
 * use: coretest list | coretest <case> [args]. Each case exits 0 on success, so they can run in parallel. */
#include "bench.h"
#include <stdarg.h>
#include <time.h>
#include "../gas.h"
static Engine E;static Cfg C;
static int check(int ok,const char*fmt,...){va_list a;__builtin_va_start(a,fmt);printf("%s ",ok?"ok  ":"FAIL");vprintf(fmt,a);printf("\n");__builtin_va_end(a);return ok?0:1;}

/* published operating points, "model" column of table 11.1 [Nm or kW] */
typedef struct{const char*id;double rpm,val;int isPower;}Row;
static const Row ROW[]={{"i4_f20c",7500,202.6,0},{"i4_f20c",8300,166.3,1},{"v8_cross_ls3",4600,578.5,0},{"v8_cross_ls3",5900,322.2,1},
 {"v8_flat_voodoo",4750,547.6,0},{"v8_flat_voodoo",7500,375.7,1},{"i6_turbo_2jz",4000,440.4,0},{"i6_turbo_2jz",5600,244.3,1},{"i4_diesel",1750,348.4,0},{"i4_diesel",3500,116.5,1}};
#define NROW ((int)(sizeof ROW/sizeof*ROW))

static int t1(void){load_cfg("i4_f20c",&C);C.leak=0;int f=0;
  for(int k=0;k<2;k++){double fs=k?96000:48000;engine_init(&E,&C,fs,.05);E.k=(Controls){.mode=MODE_FIXED,.target=2000};E.noHeat=E.noValves=E.noBurn=1;
    for(int i=0;i<fs*.06*2;i++)engine_step(&E);Totals a=E.tot;for(int i=0;i<(int)(fs*.06*10+.5);i++)engine_step(&E);
    double net=fabs(E.tot.W-a.W),comp=E.tot.comp-a.comp;f|=check(net/comp<.005,"1  motoring, %g kHz: net work is %.4f%% of compression work (limit 0.5%%)",fs/1000,100*net/comp);}
  return f;}
static int t2(const char*id){load_cfg(id,&C);int f=0;
  engine_init(&E,&C,48000,.05);E.k=(Controls){.ignition=1,.mode=MODE_FIXED,.managed=0,.pedal=.6,.target=fmin(3000,C.redline)};
  long cyc=(long)(48000*60*C.cycRev/E.k.target);for(long i=0;i<cyc*60;i++)engine_step(&E);
  Totals a=E.tot;double M0=engine_mass(&E);for(long i=0;i<cyc*20;i++)engine_step(&E);double M1=engine_mass(&E);
  double in=E.tot.massIn-a.massIn+E.tot.massFuel-a.massFuel,out=E.tot.massOut-a.massOut;
  f|=check(fabs(in-out)/in<.005,"2  %s mass balance over 20 cycles: in %.5f kg, out %.5f kg, error %.3f%% (limit 0.5%%)",id,in,out,100*(in-out)/in);
  f|=check(fabs(in-out-(M1-M0))/in<1e-4,"2  %s with stored mass counted: error %.5f%% (limit 0.01%%)",id,100*(in-out-(M1-M0))/in);return f;}

static PipeNet N;
static double press(int i){double w[4];pipe_prim(&N,i,w);return w[2]-PATM;}
static void add_pulse(const Pipe*p,double x0,double wid,double amp){double T=300,c=sqrt(p->g*RG*T),r0=PATM/RG/T; /* right-moving acoustic pulse */
  for(int i=0;i<p->n;i++){double x=(i+.5)*p->dx,q=(x-x0)/wid;if(fabs(q)>=1)continue;double dp=amp*.5*(1+cos(PI*q)),u=dp/r0/c,r=r0+dp/c/c;int j=p->s+i;
    N.r[j]=r;N.m[j]=r*u;N.E[j]=(PATM+dp)/(p->g-1)+.5*r*u*u;}}
static int t3(void){int f=0;for(int k=0;k<2;k++){double fs=k?96000:48000,dx=k?.025:.05;net_init(&N,1/fs);net_add(&N,4,.045,dx,1.4,300,300,0);Pipe*p=&N.p[0];
    add_pulse(p,.6,.4,500);int a=(int)(1.2/p->dx),b=(int)(3.2/p->dx);double ta=0,tb=0,ma=0,mb=0;
    for(int s=0;s<fs*.0095;s++){pipe_massflow(&N,0,0,0,300,0);pipe_massflow(&N,0,1,0,300,0);net_step(&N);double x=press(a),y=press(b);if(x>ma){ma=x;ta=s/fs;}if(y>mb){mb=y;tb=s/fs;}}
    double v=(b-a)*p->dx/(tb-ta),c=sqrt(1.4*RG*300);f|=check(fabs(v/c-1)<.02,"3  pulse in a sealed pipe, %g mm cells: %.1f m/s, speed of sound %.1f, error %.2f%% (limit 2%%)",dx*1000,v,c,100*(v/c-1));}
  return f;}
static int t4(void){int f=0;double L=.8,D=.042;for(int k=0;k<2;k++){double fs=k?96000:48000,dx=k?.025:.05;net_init(&N,1/fs);net_add(&N,L+END_CORR*D/2,D,dx,1.4,300,300,0);
    N.kf[0]=0;for(int i=0;i<=N.nc;i++)N.kf[i]=N.kh[i]=0;
    for(int i=0;i<N.nc;i++)N.E[i]=(PATM+300)/.4;                /* released pressure step */
    static double sig[96000];int n=(int)(fs*.25);
    for(int s=0;s<n;s++){pipe_massflow(&N,0,0,0,300,0);pipe_reservoir(&N,0,1,PATM,300,0);net_step(&N);sig[s]=press(0);}
    double best=0,fb=0,ref=sqrt(1.4*RG*300)/(4*(L+END_CORR*D/2));
    for(double q=ref*.7;q<ref*1.3;q+=ref*.0005){double a=0,b=0;for(int s=0;s<n;s++){double h=.5-.5*cos(2*PI*s/n);a+=h*sig[s]*cos(2*PI*q*s/fs);b+=h*sig[s]*sin(2*PI*q*s/fs);}if(a*a+b*b>best){best=a*a+b*b;fb=q;}}
    f|=check(fabs(fb/ref-1)<.05,"4  closed-open pipe, %g mm cells: resonance %.2f Hz, theory %.2f Hz, error %.2f%% (limit 5%%)",dx*1000,fb,ref,100*(fb/ref-1));}
  return f;}
/* Spec 7.5: parts at the side of the exhaust. A pipe carries a note into a small volume and another one leads on; the part hangs on the volume. Returns the pressure swing in the volume. kind 0 nothing, 1 resonator, 2 closed side pipe */
static double shunt(int kind,double hz,double V,double A,double Ln,double Ls){
  const double fs=96000,dt=1/fs,T=700,D=.06;static Vol v[2];net_init(&N,dt);net_add(&N,1,D,.025,1.33,T,T,1);net_add(&N,12,D,.025,1.33,T,T,1);if(kind==2)net_add(&N,Ls,.05,.025,1.33,T,T,1);for(int i=0;i<=N.nc;i++)N.kh[i]=0;
  vol_init(&v[0],8e-4,1.33,T,1,PATM);vol_init(&v[1],V,1.33,T,1,PATM);VolEnd q[3]={{0,1,0},{1,0,0},{2,0,0}};double fl=0,a=0,b=0;const int n=(int)(fs*.03);
  for(int s=0;s<2*n;s++){pipe_massflow(&N,0,0,3*sin(2*PI*hz*s*dt)*dmin(1,s*dt*200),T,1);pipe_reservoir(&N,1,1,PATM,T,1);if(kind==2)pipe_massflow(&N,2,1,0,T,1);pipe_volumes(&N,kind==2?3:2,q,v);if(kind==1)neck_step(&v[0],&v[1],A,Ln,&fl,dt);
    net_step(&N);vol_step(&v[0],dt);vol_step(&v[1],dt);if(s>=n){double p=vol_p(&v[0])-PATM,h=.5-.5*cos(2*PI*(s-n)/n);a+=h*p*cos(2*PI*hz*s*dt);b+=h*p*sin(2*PI*hz*s*dt);}}
  return hypot(a,b);}
static int notch(void){
  const double c=sqrt(1.33*RG*700),V=3e-3,A=PI/4*.04*.04,L=.08,fr=c/(2*PI)*sqrt(A/(V*L)),Ls=.6,fp=c/(4*Ls);int f=0;
  for(int kind=1;kind<3;kind++){double f0=kind==1?fr:fp,lo=1e9,at=0;for(double r=.8;r<1.21;r+=.02){double x=shunt(kind,f0*r,V,A,L,Ls)/shunt(0,f0*r,V,A,L,Ls);if(x<lo){lo=x;at=f0*r;}}double off=shunt(kind,f0*.4,V,A,L,Ls)/shunt(0,f0*.4,V,A,L,Ls);
    f|=check(fabs(at/f0-1)<.05&&lo<.25&&off>.5,"7.5 %s takes %.0f dB out at %.0f Hz, formula %.0f Hz (limit 5%%), %.1f dB far below it",kind==1?"side resonator":"side pipe",-20*log10(lo),at,f0,20*log10(off));}
  return f;}
static double wave_after(double hz,double wool,double L){const double fs=96000,T=700;net_init(&N,1/fs);net_add(&N,16,.06,.025,1.33,T,T,1);for(int i=0;i<=N.nc;i++)N.kh[i]=0;N.p[0].wool=wool;double a=0,b=0;int cell=(int)(L/N.p[0].dx);
  for(int s=0;s<(int)(fs*.028);s++){pipe_massflow(&N,0,0,.5*sin(2*PI*hz*s/fs)*dmin(1,s/fs*200),T,1);pipe_reservoir(&N,0,1,PATM,T,1);net_step(&N);pipe_wool(&N,0);if(s>fs*.018){double h=.5-.5*cos(2*PI*(s/fs-.018)/.01);a+=h*press(cell)*cos(2*PI*hz*s/fs);b+=h*press(cell)*sin(2*PI*hz*s/fs);}}return hypot(a,b);}
static int wool(void){int f=0;const double c=sqrt(1.33*RG*700);double far[2]={0,0};for(int i=0;i<3;i++){const double hz=i==0?250:i==1?500:1000,nu=5,L1=1,L2=3,g=wave_after(hz,nu,L2)/wave_after(hz,nu,L1)/(wave_after(hz,0,L2)/wave_after(hz,0,L1)),k=2*PI*hz/c,want=8.686*nu*k*k/2/c*(L2-L1),got=-20*log10(g);if(i<2)far[i]=got;
    f|=check(fabs(got-want)<.15*want+.1,"7.5 damping wool: %.0f Hz loses %.2f dB in 2 m, formula %.2f dB",hz,got,want);}
  return f|check(far[1]>3*far[0],"7.5 damping wool takes the high notes: %.2f dB at 250 Hz, %.2f dB at 500 Hz",far[0],far[1]);}
static int t5(void){int f=0;for(int k=0;k<2;k++){double fs=k?96000:48000,dx=k?.025:.05;net_init(&N,1/fs);net_add(&N,8,.05,dx,1.4,300,300,0);for(int i=0;i<=N.nc;i++)N.kf[i]=N.kh[i]=0;
    add_pulse(&N.p[0],2,1.5,1000);int a=(int)(5/N.p[0].dx);double inc=0,ref=0;
    for(int s=0;s<fs*.032;s++){pipe_massflow(&N,0,0,0,300,0);pipe_reservoir(&N,0,1,PATM,300,0);net_step(&N);double x=press(a);if(s<fs*.0125)inc=fmax(inc,x);else ref=fmin(ref,x);}
    f|=check(-ref/inc>.9&&-ref/inc<1.05,"5  open end, %g mm cells: pulse of %.0f Pa returns as %.0f Pa, reflection %.3f (limit below -0.9)",dx*1000,inc,ref,ref/inc);}
  return f;}
static int t6(int i){const Row*r=&ROW[i];load_cfg(r->id,&C);C.injTime=0;Stats s=bench(&E,&C,96000,.025,r->rpm,1,8);double v=r->isPower?s.power/1000:s.torque;
  return check(fabs(v/r->val-1)<.03,"6  %-15s %4.0f rpm: %.1f %s, reference kernel %.1f, error %+.2f%% (limit 3%%)",r->id,r->rpm,v,r->isPower?"kW":"Nm",r->val,100*(v/r->val-1));}
/* the port without its two additions (end correction, ring leakage) must reproduce engine_ref.c closely */
static int fidelity(int i){const Row*r=&ROW[i];load_cfg(r->id,&C);C.leak=C.endCorr=C.injTime=0;Stats s=bench(&E,&C,96000,.025,r->rpm,1,8);double v=r->isPower?s.power/1000:s.torque;
  return check(fabs(v/r->val-1)<.005,"6b %-15s %4.0f rpm without additions: %.2f, reference %.1f, error %+.2f%% (limit 0.5%%)",r->id,r->rpm,v,r->val,100*(v/r->val-1));}
static int t7(const char*id,double rpm,double fs,double dx){load_cfg(id,&C);double a=bench(&E,&C,fs,dx,rpm,1,8).torque,b=bench(&E,&C,2*fs,dx/2,rpm,1,8).torque;
  double lim=C.kind==KIND_TWO?.04:.02;   /* a tuned pipe turns small timing errors of a wave into torque */
  return check(fabs(a/b-1)<lim,"7  %-15s %4.0f rpm: %.1f Nm at %g kHz / %g mm, %.1f Nm at half the step, change %.2f%% (limit %.0f%%)",id,rpm,a,fs/1000,dx*1000,b,100*(a/b-1),100*lim);}

static void start(const char*id,double fs){load_cfg(id,&C);engine_init(&E,&C,fs,.05);E.k=(Controls){.ignition=1,.managed=1,.variation=1,.knock=KNOCK_GUARD,.warmRate=1};heat_set(&E,T_WARM,480);heat_walls(&E);E.u.autoStart=1;}   /* like the page: a warm engine whose exhaust has cooled for a few minutes */
static int t8(const char*id){double fs=48000;start(id,fs);double tfire=0,lo=1e9,hi=0,sum=0,peak=0;int n=0,stall=0;
  for(long s=0;s<fs*65;s++){engine_step(&E);double t=s/fs;if(!tfire&&E.u.rpmSlow>C.idle*.75)tfire=t;peak=fmax(peak,engine_rpm(&E));
    if(t>5&&s%480==0){double r=E.s.rpm;lo=fmin(lo,r);hi=fmax(hi,r);sum+=r;n++;if(E.w<=0)stall=1;}}
  int f=check(tfire>0&&tfire<3,"8  %-15s runs %.2f s after the key (limit 3 s), flare %.0f rpm",id,tfire,peak);
  double a=700,b=1000;if(C.idle>1000||C.idle<700||C.ncyl<3){a=C.idle*.8;b=C.idle*1.2;} /* motorcycles idle faster and less evenly, trucks slower than the cars the spec has in mind */
  return f|check(!stall&&lo>=a&&hi<=b,"8  %-15s idles 60 s: mean %.0f rpm, slowest cycle %.0f, fastest %.0f (limits %.0f to %.0f)",id,sum/n,lo,hi,a,b);}
static int finite_state(void){for(int i=0;i<E.nc;i++){Cyl*y=&E.cy[i];if(bad_num(y->p)||bad_num(y->T)||y->p<=0||y->p>4e7||y->m<=0)return 0;}
  for(int j=0;j<E.N.np;j++)for(int i=E.N.p[j].s;i<E.N.p[j].s+E.N.p[j].n;i++){double w[4];pipe_prim(&E.N,i,w);if(bad_num(w[0])||bad_num(w[1])||bad_num(w[2])||w[0]<=0||w[2]<=500.0||fabs(w[1])>2500)return 0;}
  for(int i=0;i<=C.nvol;i++)if(bad_num(E.v[i].E)||vol_p(&E.v[i])<=0)return 0;return !bad_num(E.w);}
static int t9(const char*id){double fs=48000;load_cfg(id,&C);engine_init(&E,&C,fs,.05);E.k=(Controls){.ignition=1,.managed=1,.variation=1,.mode=MODE_FIXED};int ok=1;long s=0;double pmin=1e9;
  double sp[]={500,C.redline,1000,C.redline*.6,500,C.redline,C.redline*1.1,300};
  for(int i=0;i<8;i++)for(int j=0;j<4;j++){E.k.target=sp[i];E.k.pedal=j&1;for(int q=0;q<fs*.2;q++,s++){engine_step(&E);if(s%16==0){if(!finite_state()){ok=0;goto out;}for(int c=0;c<E.nc;c++)pmin=fmin(pmin,E.cy[c].p);}}}
out:;int f=check(ok,"9  %-15s speed steps 300 rpm to 1.1x redline with throttle steps: all states finite and positive (lowest cylinder pressure %.2f bar)",id,pmin/1e5);
  start(id,fs);ok=1;double top=0;int ig=1;                      /* free running: blips, limiter, key off and restart */
  for(s=0;s<fs*14;s++){double t=s/fs;E.k.pedal=(t>3&&t<6)||(t>7&&t<7.15)||(t>7.5&&t<7.65);if(t>9&&ig==1){ig=0;E.k.ignition=0;}if(t>12&&ig==0){ig=2;E.k.ignition=1;E.u.autoStart=1;}
    engine_step(&E);top=fmax(top,engine_rpm(&E));if(s%16==0&&!finite_state()){ok=0;break;}}
  return f|check(ok&&top<C.limiter*1.05&&E.s.rpm>C.idle*.7,"9  %-15s start, limiter, blips, stop, restart: finite, top speed %.0f rpm (limiter %.0f), running at %.0f rpm after the restart",id,top,C.limiter,E.s.rpm);}
/* starter, stop and standstill */
static int stop(const char*id){double fs=48000;start(id,fs);double t0=0,rock=0,crank=0;int ncr=0,f=0;long s=0;
  E.k.ignition=0;E.u.autoStart=0;                               /* first crank without ignition to read the cranking speed */
  E.k.managed=0;E.k.starter=1;double cl=1e9,ch=0;for(s=0;s<fs*3;s++){engine_step(&E);if(s>fs*1.5){double r=engine_rpm(&E);crank+=r;ncr++;cl=fmin(cl,r);ch=fmax(ch,r);}}crank/=ncr;
  f|=check(crank>150&&crank<(C.kind==KIND_TWO?900:300)&&ch-cl>5,"st %-15s cranks at %.0f rpm, pulsing between %.0f and %.0f",id,crank,cl,ch);
  start(id,fs);for(s=0;s<fs*5;s++)engine_step(&E);double run=E.s.rpm;E.k.ignition=0;
  for(s=0;s<fs*6;s++){engine_step(&E);rock=fmin(rock,engine_rpm(&E));if(E.w!=0)t0=s/fs;}
  f|=check(run>C.idle*.8&&E.w==0&&t0>.2&&t0<5,"st %-15s key off at %.0f rpm: stands still after %.2f s, rocked back at up to %.0f rpm",id,run,t0,-rock);
  double th=E.th;for(s=0;s<fs;s++)engine_step(&E);f|=check(E.th==th,"st %-15s stays exactly still",id);return f;}
static int geometry(void){int f=0;Geo g;double off[2]={0,.002};for(int k=0;k<2;k++){geo_init(&g,.087,.084,.153,11,off[k]);double lo=1,hi=0,ed=0,e2=0;
    for(double t=0;t<360;t+=.01){double V,d,a,b,V1,V2,d1,d2,a1,a2,x;geo_eval(&g,t,&V,&d,&a,&b);geo_eval(&g,t-.01,&V1,&d1,&a1,&x);geo_eval(&g,t+.01,&V2,&d2,&a2,&x);lo=fmin(lo,V);hi=fmax(hi,V);
      ed=fmax(ed,fabs((V2-V1)/(.02*DEG)-d));e2=fmax(e2,fabs((a2-a1)/(.02*DEG)-b));}
    f|=check(fabs(hi/lo-11)<.001&&ed<1e-8&&e2<1e-6,"g  geometry with %.0f mm pin offset: compression %.4f, derivatives match",off[k]*1000,hi/lo);}
  double e=0;for(double x=1e-3;x<200;x*=1.01){e=fmax(e,fabs(m_log(x)-log(x)));e=fmax(e,fabs(m_exp(-x)/exp(-x)-1));e=fmax(e,fabs(m_pow(x,.7519)/pow(x,.7519)-1));}
  for(double x=-720;x<720;x+=.1){double s,c;m_sincosd(x,&s,&c);e=fmax(e,fabs(s-sin(x*DEG)));e=fmax(e,fabs(c-cos(x*DEG)));}
  return f|check(e<5e-9,"g  small math functions: largest error %.1e",e);}

/* turbochargers and superchargers. The reference kernel has none, so these checks compare with textbook relations and with what real ones do */
static double hold(const char*id,double rpm,double T,int relief){load_cfg(id,&C);engine_init(&E,&C,48000,.05);if(relief>=0)E.c.relief=relief;E.k=(Controls){.ignition=1,.managed=1,.mode=MODE_FIXED,.pedal=1,.target=rpm};
  E.w=rpm*PI/30;for(long s=0;s<48000*T;s++)engine_step(&E);return 1/48000.;}
static int shaftBalance(const char*id,double rpm){const double dt=hold(id,rpm,4,-1);Stage*q=&E.a.st[0];const StageCfg*c=&C.st[0];double in=0,out=0,m=0,ideal=0,k0=.5*c->J*q->w*q->w;long n=(long)(48000*20*120/rpm);
  for(long s=0;s<n;s++){double w=q->w;engine_step(&E);in+=q->tauT*w*dt;out+=q->tauC*w*dt;m+=q->m*dt;ideal+=q->m>0&&q->eta>0?q->m*1004.5*TATM*(pow((E.a.ch[C.thrFrom-1].E*.4/C.Vch[C.thrFrom-1])/PATM,.4/1.4)-1)/q->eta*dt:0;}
  double k1=.5*c->J*q->w*q->w,t=n*dt;int f=check(out>.8*in&&out<.97*in&&fabs(k1-k0)<.03*in,"tb %-13s %4.0f rpm: turbine %.2f kW, compressor %.2f kW, bearings take the rest (%.0f%%), %.0f rpm",id,rpm,in/t/1e3,out/t/1e3,100*(1-out/in),q->w*30/PI);
  return f|check(fabs(out/ideal-1)<.08,"tb %-13s compressor power against cp T1 (PR^0.286 - 1)/eta from the pressure in the charge pipe: %+.1f%% (limit 8%%)",id,100*(out/ideal-1));}
/* full pedal from a light load at a held speed: the boost must arrive late, then settle at the target */
static int lag(const char*id,double rpm,double lo,double hi){load_cfg(id,&C);engine_init(&E,&C,48000,.05);E.k=(Controls){.ignition=1,.managed=1,.mode=MODE_FIXED,.pedal=.1,.target=rpm};double t90=0,top=-1,sum=0,q2=0;long n=0;
  for(long s=0;s<48000*2.5;s++)engine_step(&E);E.k.pedal=1;for(long s=0;s<48000*6;s++){engine_step(&E);double t=s/48000.,want=E.a.target;if(!t90&&E.a.pf>.9*want&&t>.05)t90=t;top=fmax(top,E.a.pf);if(t>5){sum+=E.a.pf-want;q2+=(E.a.pf-want)*(E.a.pf-want);n++;}}
  double m=sum/n,sd=sqrt(q2/n-m*m);int f=check(t90>lo&&t90<hi,"tb %-13s %4.0f rpm: 90%% of the boost after %.2f s (expected %.1f to %.1f s)",id,rpm,t90,lo,hi);
  return f|check(fabs(m)<.06&&sd<.06&&top-E.a.target<.2,"tb %-13s holds %.2f bar: mean error %+.3f, ripple %.3f, highest %.2f bar",id,E.a.target,m,sd,top);}
/* throttle shut under boost. Without a relief valve the flow must turn back and swing, with one it must not */
static int surge(const char*id,double rpm){int f=0;double freq[2]={0,0};int back[2]={0,0};for(int v=0;v<2;v++){hold(id,rpm,3,v?RV_RECIRC:RV_NONE);E.k.pedal=0;double last=0,first=0;int n=0,neg=E.a.st[0].m<0;
    for(long s=0;s<48000*.6;s++){engine_step(&E);double m=E.a.st[0].m;if(m<-.004&&!neg){neg=1;double t=s/48000.;if(!n)first=t;last=t;n++;}if(m>.004)neg=0;}back[v]=n;if(n>1)freq[v]=(n-1)/(last-first);}
  f|=check(back[0]>=3&&freq[0]>8&&freq[0]<40,"tb %-13s throttle shut at %4.0f rpm, no relief valve: the flow turns back %d times at %.1f Hz",id,rpm,back[0],freq[0]);
  return f|check(back[1]<=1,"tb %-13s the same with a relief valve: %d times",id,back[1]);}
static int sequential(void){hold("i6_turbo_2jz",3000,2.5,-1);double a=E.a.st[0].w,b=E.a.st[1].w,on=E.a.st[1].on,m1=E.a.st[1].m;hold("i6_turbo_2jz",4500,2.5,-1);
  return check(on==0&&fabs(m1)<1e-3&&b>.2*a&&E.a.st[1].on==1&&fabs(E.a.st[0].w/E.a.st[1].w-1)<.02,"tb 2JZ: at 3000 rpm the second turbo idles along at %.0f%% speed without delivering, at 4500 rpm both share the work",100*b/a);}
static int charger(const char*id,double rpm){int f=0;const double dt=hold(id,rpm,1.5,-1);Stage*q=&E.a.st[0];double P=0,ideal=0,W0=E.tot.Wsc;long n=(long)(48000*20*120/rpm);
  for(long s=0;s<n;s++){engine_step(&E);double p1=C.st[0].from>0?E.a.ch[0].E*.4/C.Vch[0]:PATM,T1=C.st[0].from>0?vol_T(&E.a.ch[0]):TATM,p2=C.st[0].to>0?E.a.ch[0].E*.4/C.Vch[0]:vol_p(&E.v[0]);P+=q->power*dt;ideal+=dmax(q->m,0)*1004.5*T1*(pow(dmax(1,p2/p1),.4/1.4)-1)*dt;}
  double eta=ideal/P,boost=E.a.pf,drive=(E.tot.Wsc-W0)/(n*dt);
  f|=check(eta>.45&&eta<.85&&drive>P/(n*dt),"tb %-13s %5.0f rpm: %.2f bar, drive %.1f kW from the crank, efficiency %.2f, rotors %.0f rpm",id,rpm,boost,drive/1e3,eta,q->w*30/PI);
  engine_init(&E,&C,48000,.05);E.k=(Controls){.ignition=1,.managed=1,.mode=MODE_FIXED,.pedal=.08,.target=rpm};for(long s=0;s<48000*1.5;s++)engine_step(&E);E.k.pedal=1;double t90=0;for(long s=0;s<48000&&!t90;s++){engine_step(&E);if(E.a.pf>.9*boost)t90=s/48000.;}
  return f|check(t90>0&&t90<.45,"tb %-13s 90%% of its boost after %.2f s, no waiting for exhaust gas",id,t90);}
static int square(void){double b[2];for(int i=0;i<2;i++){hold("i4_ninja_h2",i?10000:7000,1.2,-1);double s=0;for(int k=0;k<9600;k++){engine_step(&E);s+=E.a.pf/9600;}b[i]=s;}
  double x=b[1]/b[0],e=log(x)/log(10000/7000.);return check(e>1.5&&e<2.7,"tb centrifugal boost from 7000 to 10000 rpm: %.2f to %.2f bar, grows with speed to the power %.2f (spec: about 2)",b[0],b[1],e);}

/* milestone 9. None of this is in the reference kernel: knock against its own formula and against what real engines do, then temperatures and engine control */
#include "../knock.h"
static void run(double T){for(long s=0;s<(long)(48000*T);s++)engine_step(&E);}
static void hot(const char*id,double rpm,double pedal,int knock){load_cfg(id,&C);engine_init(&E,&C,48000,.05);E.k=(Controls){.ignition=1,.managed=1,.variation=1,.mode=MODE_FIXED,.pedal=pedal,.target=rpm,.knock=knock,.warmRate=1};E.w=rpm*PI/30;}
static int knockFormula(void){int f=0;double worst=0;for(double on=80;on<=105;on+=25)for(double p=10;p<=80;p*=2)for(double T=700;T<=1000;T+=100){
      double tau=0.01768*pow(on/100,3.402)*pow(p,-1.7)*exp(3800/T),I=0,t=0,dt=tau/4000,sc=knock_scale(on);while(I<1){I+=dt*knock_rate(sc,log(p),T);t+=dt;}worst=fmax(worst,fabs(t/tau-1));}
  f|=check(worst<1e-3,"kn gas held at one pressure and temperature ignites after the time of the formula, largest error %.3f%%",100*worst);
  double r=knock_rate(knock_scale(95),log(40),850)/knock_rate(knock_scale(98),log(40),850);f|=check(fabs(r-pow(98/95.,3.402))<1e-6,"kn 98 instead of 95 octane gives %.0f%% more time",100*(r-1));
  double fr=knock_freq(.086,2400);return f|check(fr>6200&&fr<6900,"kn first ringing mode of an 86 mm bore: %.0f Hz (spec: about 6500)",fr);}
/* recommended fuel: silent without any protection. 80 octane and 8 degrees more advance: it knocks, the knock control finds a safe timing, and that costs torque */
static int knockEngine(const char*id,double rpm){int f=0;load_cfg(id,&C);double sp[3]={fmax(1500,1.4*C.idle),rpm,.95*C.redline};long bad=0;double all=0;for(int i=0;i<3;i++){hot(id,sp[i],1,KNOCK_FREE);run(3);bad+=E.tot.nknock;all+=3*sp[i]/120*E.nc;}
  f|=check(bad<.004*all,"kn %-14s RON %.0f, no knock control, full load at %.0f, %.0f and %.0f rpm: %ld knocks in %.0f cycles",id,C.octane,sp[0],sp[1],sp[2],bad,all);
  double T[3];long n[3];double ret=0,sev=0,top=0,zero=0,tr=0;for(int k=0;k<3;k++){hot(id,rpm,1,k==1?KNOCK_FREE:KNOCK_GUARD);if(k){E.c.octane=80;engine_fuel(&E);}if(k==1)E.k.advance=8;run(4);Totals a=E.tot;double last=0;
    for(long s=0;s<48000*2;s++){engine_step(&E);double q=E.cy[0].ring;if(k==1){top=fmax(top,fabs(q));if(fabs(q)>2e4||fabs(last)>2e4){if(q*last<0)zero++;tr+=1/48000.;}last=q;}}
    Stats s;engine_stats(&E,&a,&E.tot,&s);T[k]=s.torque;n[k]=E.tot.nknock-a.nknock;if(k==1)sev=(E.tot.knockSum-a.knockSum)/fmax(1,n[k]);if(k==2)for(int i=0;i<E.nc;i++)ret+=E.cy[i].ret/E.nc;}
  double cyc=2*rpm/120*E.nc,fr=zero/2/fmax(tr,1e-9);f|=check(n[1]>.3*cyc&&fr>4500&&fr<9500,"kn %-14s 80 octane and 8 deg advance at %.0f rpm: %.0f%% of the cycles knock with %.0f%% of the fuel left, ringing with up to %.0f bar at %.0f Hz",id,rpm,100*n[1]/cyc,100*sev,top/1e5,fr);
  return f|check(n[2]<.15*cyc&&ret>.8&&T[2]<T[0]*.998,"kn %-14s 80 octane with knock control: %.1f%% of the cycles, timing %.1f deg later, %.0f instead of %.0f Nm",id,100*n[2]/cyc,ret,T[2],T[0]);}
static int spread(const char*id){double v[2];int f=0;for(int k=0;k<2;k++){hot(id,k?C.redline*.6:0,k,KNOCK_GUARD);if(k==0){E.k.mode=MODE_FREE;E.w=0;E.k.pedal=0;E.u.autoStart=1;}run(k?2:7);
    static double W[MAXCYL];double s1[MAXCYL]={0},s2[MAXCYL]={0};int n[MAXCYL]={0};double last[MAXCYL];for(int i=0;i<E.nc;i++){W[i]=0;last[i]=E.cy[i].th;n[i]=-1;}
    for(long s=0;s<48000*(k?4:20);s++){engine_step(&E);for(int i=0;i<E.nc;i++){Cyl*y=&E.cy[i];if(y->th<180||y->th>540)W[i]+=y->p*y->dV*E.dth*DEG;if(last[i]<360&&y->th>=360){if(n[i]>=0){s1[i]+=W[i];s2[i]+=W[i]*W[i];}n[i]++;W[i]=0;}last[i]=y->th;}}
    double c=0;for(int i=0;i<E.nc;i++){double m=s1[i]/n[i];c+=sqrt(fmax(0,s2[i]/n[i]-m*m))/m/E.nc;}v[k]=100*c;}
  f|=check(v[1]>.7&&v[1]<2.6,"cv %-14s work per cycle spreads by %.1f%% at full load (spec: 1 to 2%%)",id,v[1]);return f|check(C.diesel?v[0]>.7&&v[0]<8:v[0]>4&&v[0]<13,"cv %-14s and by %.1f%% at idle (%s)",id,v[0],C.diesel?"a diesel burns steadier than the 5 to 10% of petrol engines":"spec: 5 to 10%");}
static int coldStart(const char*id){load_cfg(id,&C);engine_init(&E,&C,48000,.05);E.k=(Controls){.ignition=1,.managed=1,.variation=1,.knock=KNOCK_GUARD,.warmRate=1};heat_set(&E,263,263);heat_walls(&E);E.u.autoStart=1;double t0=0,lo=1e9,sum=0;int n=0;
  for(long s=0;s<48000*14;s++){engine_step(&E);double t=s/48000.;if(!t0&&E.u.rpmSlow>C.idle*.75)t0=t;if(t>6){lo=fmin(lo,E.s.rpm);if(E.w<=0)lo=0;sum+=E.s.rpm;n++;}}
  return check(t0>0&&t0<4&&lo>C.idle*.9&&sum/n>C.idle*1.08,"te %-14s at -10 C: runs after %.2f s, fast idle %.0f rpm (warm %.0f), slowest %.0f, friction times %.2f",id,t0,sum/n,C.idle,lo,E.h.fric);}
static int warmUp(const char*id){hot(id,2500,.3,KNOCK_GUARD);E.k.warmRate=40;heat_set(&E,293,293);int f=0;double f0=E.h.fric,t=0;while(E.h.Tc<353&&t<60){engine_step(&E);t+=1/48000.;}double min=t*40/60;f|=check(f0>1.5&&f0<=2.01,"te %-14s friction of the cold engine: times %.2f (spec: 1.5 to 2)",id,f0);
  f|=check(min>1&&min<20,"te %-14s light load at 2500 rpm: coolant at 80 C after %.1f minutes",id,min);run(15);
  f|=check(E.h.Tc>355&&E.h.Tc<378&&E.h.To>E.h.Tc-6&&E.h.To<395&&E.h.fric<1.12,"te %-14s the thermostat holds %.0f C, oil %.0f C, friction times %.2f",id,E.h.Tc-273,E.h.To-273,E.h.fric);return f;}
static int glow(const char*id){double T[2];for(int k=0;k<2;k++){hot(id,k?C.redline*.85:1000,k?1:.02,KNOCK_GUARD);heat_set(&E,363,k?700:700);double t=0;for(double last=0;t<60&&fabs(E.h.Tm-last)>.6;t+=3){last=E.h.Tm;for(int j=0;j<30;j++){double a=E.h.Tm;run(.1);E.h.Tm=clampd(a+(E.h.Tm-a)*8,300,1400);heat_walls(&E);}}T[k]=E.h.Tm-273;}
  return check(T[0]<480&&T[1]>520&&T[1]<950,"te %-14s exhaust metal settles at %.0f C at idle speed and %.0f C at full load (red glow starts near 500)",id,T[0],T[1]);}
static int cut(const char*id){double out[2],after[2],px[2]={0,0};int f=0;for(int k=0;k<2;k++){hot(id,C.limiter-200,1,KNOCK_GUARD);E.k.mode=MODE_FREE;E.k.limiter=k?LIM_SPARK:LIM_FUEL;run(1);double m=E.h.mOut,a=E.h.Eafter;Totals q=E.tot;double M0=engine_mass(&E);
    for(long s=0;s<48000;s++){engine_step(&E);for(int i=1;i<=C.nvol;i++)px[k]=fmax(px[k],vol_p(&E.v[i]));}out[k]=E.h.mOut-m;after[k]=E.h.Eafter-a;
    double in=E.tot.massIn-q.massIn+E.tot.massFuel-q.massFuel,o=E.tot.massOut-q.massOut,e=(in-o-(engine_mass(&E)-M0))/in;f|=check(fabs(e)<2e-3,"un %-14s %s cut: mass balance %.4f%%",id,k?"spark":"fuel",100*e);}
  return f|check(out[1]>8*out[0]+1e-3&&after[1]>8*after[0]&&px[1]>px[0]*1.1&&px[1]<8e5,"un %-14s spark cut sends %.1f g/s of fuel into the exhaust, fuel cut %.2f. %.0f and %.0f kW burn there, up to %.1f and %.1f bar",id,1e3*out[1],1e3*out[0],after[1]/1e3,after[0]/1e3,px[1]/1e5,px[0]/1e5);}
static int mixture(const char*id){hot(id,2500,.12,KNOCK_GUARD);run(8);double lo=9,hi=0,s1=0;long n=0;for(long s=0;s<48000*4;s++){engine_step(&E);double x=E.u.trim;lo=fmin(lo,x);hi=fmax(hi,x);s1+=E.u.lamS;n++;}
  int f=check(E.u.closed&&fabs(s1/n-1)<.02&&hi-lo>.02&&hi-lo<.15,"mx %-14s lambda control at part load: mean lambda %.3f, the fuel swings between %.3f and %.3f of the plan",id,s1/n,lo,hi);
  E.k.pedal=.5;double top=0,end=0;for(long s=0;s<48000*3;s++){engine_step(&E);if(s<48000)top=fmax(top,E.cy[0].lam<3?E.cy[0].lam:0);if(s>48000*2.5)end=E.u.lamS;}
  return f|check(top>(C.di?.9:1.03)&&top<1.6&&fabs(end-1)<.06,"mx %-14s throttle opened fast: %s lambda up to %.2f, back at %.2f",id,C.di?"direct injection,":"fuel stays on the port walls,",top,end);}
static int stunts(const char*id){int f=0;double b[2],w[2],a[2],T[2];for(int k=0;k<2;k++){load_cfg(id,&C);engine_init(&E,&C,48000,.05);E.k=(Controls){.ignition=1,.managed=1,.variation=1,.knock=KNOCK_GUARD,.warmRate=1,.launch=k?4000:0};E.u.autoStart=1;run(2);E.k.pedal=k?1:.05;run(3);b[k]=E.a.pf;if(k)f|=check(fabs(engine_rpm(&E)-4000)<200,"st %-14s launch control holds %.0f rpm at full pedal",id,engine_rpm(&E));}
  f|=check(b[1]>.3&&b[1]>b[0]+.25,"st %-14s and has %.2f bar ready before the car moves, %.2f without",id,b[1],b[0]);
  for(int k=0;k<2;k++){hot(id,4500,1,KNOCK_GUARD);E.k.antilag=k;run(3);E.k.pedal=0;run(2);w[k]=E.a.st[0].w*30/PI;E.k.pedal=1;double t=0;while((t<.05||E.a.pf<.9*E.a.target)&&t<3){engine_step(&E);t+=1/48000.;}a[k]=t;}
  f|=check(w[1]>1.6*w[0]&&a[1]<a[0],"st %-14s 2 s off the throttle: turbo at %.0f rpm with anti-lag, %.0f without. Boost back after %.2f and %.2f s",id,w[1],w[0],a[1],a[0]);
  for(int k=0;k<2;k++){load_cfg(id,&C);engine_init(&E,&C,48000,.05);E.k=(Controls){.ignition=1,.managed=1,.variation=1,.knock=KNOCK_GUARD,.warmRate=1,.pops=k*2,.pedal=0};E.u.autoStart=1;run(2);E.k.pedal=1;run(.8);E.k.pedal=0;run(.3);double x=E.h.Eafter;run(1.2);T[k]=(E.h.Eafter-x)/1.2;run(5);if(k)f|=check(E.s.rpm>.8*C.idle&&E.s.rpm<1.6*C.idle,"st %-14s idles at %.0f rpm afterwards",id,E.s.rpm);}
  return f|check(T[1]>5e3&&T[1]>10*T[0],"st %-14s pops: %.1f kW burn in the exhaust on the overrun, %.1f without them",id,T[1]/1e3,T[0]/1e3);}

static const char*IDS[]={"i4_f20c","v8_cross_ls3","v8_flat_voodoo","i6_turbo_2jz","i4_diesel","i3_ecoboost","i4_b48_20i","i4_b48_30i","i4_b48_35i","i5_audi_tfsi","v6_vq35","v10_s85","v10_lfa","i4_prius","v12_s70","flat4_ej257","flat6_gt3","i2_cp2","v2_twincam96","v8_hellcat","v8_lt4","i4_ninja_h2","i4_tsi_twin","i6_d13k","r2_renesis","t1_rotax_max"};
enum{NID=sizeof IDS/sizeof*IDS};
/* 10: rotor and housing of the Renesis against the closed formulas of spec 5.3 */
static int rotary(void){load_cfg("r2_renesis",&C);Geo g;geo_rotary(&g,C.ecc,C.rotR,C.rotW,C.CR);int f=0;double lo=1,hi=0,ev=0,ed=0,Vd=3*sqrt(3)*C.ecc*C.rotR*C.rotW;
  for(double s=0;s<1080;s+=.25){double V,d,a,b,V1,V2,x,want=Vd/(C.CR-1)+Vd/2*(1-cos(s*2/3*DEG));geo_eval(&g,s*2/3,&V,&d,&a,&b);geo_eval(&g,s*2/3-.01,&V1,&x,&x,&x);geo_eval(&g,s*2/3+.01,&V2,&x,&x,&x);
    lo=fmin(lo,V);hi=fmax(hi,V);ev=fmax(ev,fabs(V/want-1));ed=fmax(ed,fabs((V2-V1)/(.02*DEG)-d));}
  f|=check(fabs((hi-lo)*1e6-654.7)<.2,"10 r2_renesis chamber displacement %.1f cc (Mazda 654 cc, formula 654.7)",(hi-lo)*1e6);
  f|=check(ev<1e-5&&ed<1e-8&&fabs(hi/lo-10)<.001,"10 r2_renesis volume follows Vmin + Vd/2 (1 - cos(2/3 shaft angle)) within %.1e, compression %.3f",ev,hi/lo);
  /* six chambers, each needs three turns of the shaft: two power strokes per turn, evenly spaced */
  int bin[6]={0};for(int i=0;i<C.ncyl;i++){double s=fmod(C.fire[i]*1.5,1080);bin[((int)(s/180+.01))%6]++;}int even=1;for(int i=0;i<6;i++)even&=bin[i]==1;
  f|=check(C.ncyl==6&&even&&C.cycRev==3,"10 r2_renesis: a power stroke every 180 degrees of the shaft");
  double t0=bench(&E,&C,48000,.05,5500,1,8).torque;C.apexLeak=0;double t1=bench(&E,&C,48000,.05,5500,1,8).torque;load_cfg("r2_renesis",&C);double s0=bench(&E,&C,48000,.05,1500,1,8).torque;C.apexLeak=0;double s1=bench(&E,&C,48000,.05,1500,1,8).torque;
  return f|check(s1/s0>1.05&&s1/s0>t1/t0,"10 r2_renesis: the apex seals cost %.0f%% of the torque at 1500 rpm and %.0f%% at 5500 rpm",100*(1-s0/s1),100*(1-t0/t1));}
/* 11: ports, crankcase and tuned pipe */
static int scavenge(void){int f=0;load_cfg("t1_rotax_max",&C);double fresh[2];for(int k=0;k<2;k++){C.scav=k?3:1;engine_init(&E,&C,144000,.05/3);E.k=(Controls){.mode=MODE_FIXED,.target=0};E.noBurn=E.noHeat=1;
    /* the piston stands at the bottom, everything has one temperature, and the crankcase pushes fresh air through the burned gas */
    Cyl*y=&E.cy[0];Case*q=&E.cs[0];E.w=0;y->th=180;double a,b,c;geo_eval(&E.g,180,&y->V,&a,&b,&c);y->T=300;y->p=PATM;y->m=PATM*y->V/RG/300;y->Y=y->m;y->F=0;y->E=y->m*emix(300,1);
    q->V0=1;q->V=1;q->T=300;q->p=PATM*1.03;q->m=q->p*q->V/RG/300;q->E=q->p*q->V/.38;q->Y=q->F=0;q->del=q->sum=0;double lam=0,worst=0;
    for(int s=0;s<144000*.05&&lam<2.5;s++){engine_step(&E);y->th=180;lam+=y->flowI/144000/y->m;double eta=1-y->Y/y->m;if(!k&&s%16==0)worst=fmax(worst,fabs(eta-(1-exp(-lam))));if(lam<1)fresh[k]=eta;}
    if(!k)f|=check(worst<.02&&lam>2,"11 perfect mixing: fresh share follows 1 - exp(-delivery) up to a delivery of %.1f, largest difference %.3f",lam,worst);}
  return f|check(fresh[1]>fresh[0]+.1&&fresh[1]<1,"11 at a delivery ratio of 1 perfect mixing leaves %.2f fresh gas in the cylinder, these ports %.2f",fresh[0],fresh[1]);}
static int tunedPipe(void){int f=0;double t[3];load_cfg("t1_rotax_max",&C);Stats s=bench(&E,&C,144000,.05/3,9000,1,10);t[0]=s.torque;double ref=PATM/RG/TATM*E.g.Vd;f|=check(s.ve*1.02>.7&&E.cs[0].del/ref<1.6,"11 at 9000 rpm %.2f cylinder fillings are pumped over and %.2f stay",E.cs[0].del/ref,s.ve);
  for(int i=0;i<C.nsec;i++)C.secD0[i]=C.secD1[i]=.05;t[1]=bench(&E,&C,144000,.05/3,9000,1,10).torque;
  f|=check(t[1]<.8*t[0],"11 a plain tube instead of the expansion chamber: %.1f instead of %.1f Nm",t[1],t[0]);
  return f;}
/* the exhaust valve must pay off below the speed at which it opens. A single speed says little, because the waves in the pipe help one port height or the other from speed to speed */
static int exhaustValve(void){const double R[4]={4000,5000,6500,7500};double g=0;char b[120];int n=0;
  for(int i=0;i<4;i++){double t[2];for(int k=0;k<2;k++){load_cfg("t1_rotax_max",&C);C.switchRpm=k?99999:1;t[k]=bench(&E,&C,144000,.05/3,R[i],1,10).torque;}g+=(t[1]/t[0]-1)/4;n+=snprintf(b+n,sizeof b-n,"%s%.0f rpm %+.1f%%",i?", ":"",R[i],100*(t[1]/t[0]-1));}
  return check(g>.03,"11 a lowered exhaust valve gives %+.1f%% torque: %s",100*g,b);}
/* 12: pressure rise and ignition delay of the injection model */
static int pilot(const char*id,double rpm){int f=0;double rise[3],delay[3],lam[3];for(int k=0;k<3;k++){load_cfg(id,&C);engine_init(&E,&C,48000,.05);E.k=(Controls){.ignition=1,.mode=MODE_FIXED,.pedal=.25,.target=rpm,.managed=1,.quick=1,.warmRate=0,.noPilot=k>0};E.w=rpm*PI/30;air_prime(&E);if(k==2)heat_set(&E,263,263);
    long n=(long)(48000*2.5);for(long i=0;i<n;i++)engine_step(&E);double dp=0,l=E.cy[0].p,d=0;int was=E.cy[0].lit,nd=0;
    for(long i=0;i<48000*120/rpm*10;i++){engine_step(&E);Cyl*y=&E.cy[0];double t=y->th>360?y->th-720:y->th;if(fabs(t)<60)dp=fmax(dp,(y->p-l)*48000/(rpm*6));l=y->p;if(y->lit&&!was&&fabs(t)<90){d+=t-(k?y->th0:y->late);nd++;}was=y->lit;}
    rise[k]=dp/1e5;delay[k]=d/fmax(nd,1)/(rpm*6)*1000;lam[k]=nd;}
  f|=check(lam[0]>=9&&rise[1]>1.3*rise[0],"12 %-12s pressure rises by %.1f bar per degree, without pilot injection by %.1f. That jump is the clatter",id,rise[0],rise[1]);
  return f|check(delay[2]>1.2*delay[1]&&delay[1]>.1&&delay[1]<2,"12 %-12s ignition delay %.2f ms warm, %.2f ms with metal at -10 C",id,delay[1],delay[2]);}
int main(int n,char**a){setvbuf(stdout,0,_IOLBF,0);const char*c=n>1?a[1]:"list";
  if(!strcmp(c,"list")){puts("notch\nwool\nrotary\nscavenge\ntunedpipe\nexhaustvalve\npilot i4_diesel 1500\npilot i6_d13k 1100\nhalving r2_renesis 5500 48000 .05\nhalving t1_rotax_max 9000 144000 .0166667\nhalving t1_rotax_max 11500 144000 .0166667\ngeometry\nmotoring\npulse\nresonance\nopenend");
    for(int i=0;i<NROW;i++)printf("table %d\n",i);for(int i=0;i<NROW;i++)printf("fidelity %d\n",i);
    puts("halving i4_f20c 7500 96000 .025\nhalving i4_f20c 7500 48000 .05\nhalving v8_cross_ls3 4600 48000 .05\nhalving v8_flat_voodoo 7500 48000 .05\nhalving i6_turbo_2jz 5600 48000 .05\nhalving i4_diesel 1750 48000 .05");
    puts("shaft i4_b48_30i 3000\nshaft i4_diesel 1750\nshaft flat4_ej257 5000\nlag i4_b48_30i 2000 .7 3\nlag i4_b48_30i 4000 .15 1\nlag i6_turbo_2jz 4500 .15 1.5\nlag i4_diesel 1750 .2 2.5\nlag flat4_ej257 3500 .4 3.5\nlag i4_tsi_twin 2000 .05 1.5\nlag i4_tsi_twin 4500 .1 1.5\nsurge i4_b48_30i 3500\nsurge i5_audi_tfsi 4000\nsequential\ncharger v8_hellcat 4800\ncharger v8_lt4 6000\ncharger i4_ninja_h2 10500\nsquare");
    puts("knockformula\nknock i4_f20c 3500\nknock v8_cross_ls3 3000\nknock i4_b48_30i 2500\nknock i6_turbo_2jz 4500\nknock v2_twincam96 3000\nknock v8_hellcat 3000\nspread i4_f20c\nspread v8_cross_ls3\nspread i4_b48_30i\nspread i4_diesel\nwarmup i4_f20c\nwarmup v8_cross_ls3\nwarmup i4_b48_30i\nwarmup i4_diesel\nglow i4_f20c\nglow v8_cross_ls3\nglow i6_turbo_2jz\ncut i4_f20c\ncut v8_flat_voodoo\ncut i4_b48_30i\nmixture v8_cross_ls3\nmixture i4_f20c\nmixture i4_b48_30i\nstunts i6_turbo_2jz\nstunts i4_b48_30i");
    for(int i=0;i<NID;i++)printf("cold %s\n",IDS[i]);
    for(int i=0;i<NID;i++)printf("mass %s\nidle %s\nsteps %s\nstop %s\n",IDS[i],IDS[i],IDS[i],IDS[i]);return 0;}
  if(!strcmp(c,"geometry"))return geometry();if(!strcmp(c,"motoring"))return t1();if(!strcmp(c,"pulse"))return t3();if(!strcmp(c,"resonance"))return t4();if(!strcmp(c,"openend"))return t5();
  if(!strcmp(c,"notch"))return notch();if(!strcmp(c,"wool"))return wool();if(!strcmp(c,"rotary"))return rotary();if(!strcmp(c,"scavenge"))return scavenge();if(!strcmp(c,"tunedpipe"))return tunedPipe();if(!strcmp(c,"exhaustvalve"))return exhaustValve();
  if(!strcmp(c,"sequential"))return sequential();if(!strcmp(c,"square"))return square();
  if(!strcmp(c,"knockformula"))return knockFormula();
  if(n>3){double r=atof(a[3]);if(!strcmp(c,"pilot"))return pilot(a[2],r);if(!strcmp(c,"knock"))return knockEngine(a[2],r);if(!strcmp(c,"shaft"))return shaftBalance(a[2],r);if(!strcmp(c,"lag"))return lag(a[2],r,atof(a[4]),atof(a[5]));if(!strcmp(c,"surge"))return surge(a[2],r);if(!strcmp(c,"charger"))return charger(a[2],r);}
  if(n>2){if(!strcmp(c,"table"))return t6(atoi(a[2]));if(!strcmp(c,"fidelity"))return fidelity(atoi(a[2]));if(!strcmp(c,"mass"))return t2(a[2]);if(!strcmp(c,"idle"))return t8(a[2]);if(!strcmp(c,"steps"))return t9(a[2]);if(!strcmp(c,"stop"))return stop(a[2]);
    if(!strcmp(c,"spread")){load_cfg(a[2],&C);return spread(a[2]);}if(!strcmp(c,"cold"))return coldStart(a[2]);if(!strcmp(c,"warmup"))return warmUp(a[2]);if(!strcmp(c,"glow")){load_cfg(a[2],&C);return glow(a[2]);}if(!strcmp(c,"cut")){load_cfg(a[2],&C);return cut(a[2]);}if(!strcmp(c,"mixture"))return mixture(a[2]);if(!strcmp(c,"stunts"))return stunts(a[2]);
    if(!strcmp(c,"halving"))return t7(a[2],atof(a[3]),atof(a[4]),atof(a[5]));
    if(!strcmp(c,"run")){load_cfg(a[2],&C);double fs=n>5?atof(a[5]):96000,dx=n>6?atof(a[6]):.025;clock_t t0=clock();Stats s=bench(&E,&C,fs,dx,atof(a[3]),atof(a[4]),8);print_stats(a[2],atof(a[4]),&s);
      printf("  %.2fx real time\n",E.tot.t/((double)(clock()-t0)/CLOCKS_PER_SEC));return 0;}}
  if(n>2&&!strcmp(c,"trace")){start(a[2],48000);double T=n>3?atof(a[3]):8;for(long s=0;s<48000*T;s++){engine_step(&E);if(s%4800==0)printf("t %.1f rpm %5.0f cyc %5.0f area %.4f I %.4f dca %5.1f load %.2f map %.2f resid %.2f imep %.2f fmep %.2f ve %.2f\n",s/48000.,engine_rpm(&E),E.s.rpm,E.u.area,E.u.idleI,E.u.dca50,E.u.load,vol_p(&E.v[0])/1e5,E.s.resid,E.s.imep,E.s.fmep,E.s.ve);}return 0;}
  fprintf(stderr,"unknown case %s\n",c);return 2;}
