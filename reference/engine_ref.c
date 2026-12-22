/* engine_ref.c - offline reference kernel for the ICE simulator spec.
 * 0D cylinders + 1D finite-volume pipes (MUSCL-Hancock + HLL) + 0D junction volumes.
 * SI units, crank angles in degrees, cylinder angle 0 = firing TDC, cycle 0..720.
 * build: gcc -O3 -march=native -ffast-math engine_ref.c -o engine_ref -lm
 * use:   ./engine_ref <preset> <rpm> <throttle 0..1> [out.wav seconds]            (fixed speed dyno)
 */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include <time.h>
#define PI 3.14159265358979323846
#define RG 287.0
#define PATM 101325.0
#define TATM 298.0
#define MAXC 200
#define MAXCYL 12
static double clampd(double x,double a,double b){return x<a?a:(x>b?b:x);}

/* ---------- in-cylinder gas: e(T)=int cv dT, referenced to 298 K, u=fresh b=burned ---------- */
static double poly(double T,double a,double b,double c){return T*(a+T*(b*0.5+T*c/3));}
static double cvmix(double T,double y){return (1-y)*(655+T*(0.225-3.5e-5*T))+y*(700+T*(0.26-2.0e-5*T));}
static double emix(double T,double y){
  return (1-y)*(poly(T,655,0.225,-3.5e-5)-poly(298,655,0.225,-3.5e-5))
        +y*(poly(T,700,0.26,-2e-5)-poly(298,700,0.26,-2e-5));}
static double Tfrom(double e,double y,double T){for(int i=0;i<3;i++)T=clampd(T-(emix(T,y)-e)/cvmix(T,y),200,3500);return T;}

/* ---------- 1D pipe ---------- */
typedef struct{int n;double A,D,dx,g,Tw,fr,ht;double r[MAXC],m[MAXC],E[MAXC],Y[MAXC];double fl[4],fr_[4];}Pipe;
static void pipe_init(Pipe*p,double L,double D,double dxT,double g,double Tw,double T0,double y){
  memset(p,0,sizeof*p);p->n=(int)fmax(4,round(L/dxT));p->dx=L/p->n;p->D=D;p->A=PI*D*D/4;p->g=g;p->Tw=Tw;p->fr=0.03;p->ht=1.5;
  for(int i=0;i<p->n;i++){p->r[i]=PATM/RG/T0;p->m[i]=0;p->E[i]=PATM/(g-1);p->Y[i]=y*p->r[i];}}
static void prim(const Pipe*p,int i,double*w){double r=p->r[i],u=p->m[i]/r;w[0]=r;w[1]=u;w[2]=fmax(500,(p->g-1)*(p->E[i]-0.5*r*u*u));w[3]=p->Y[i]/r;}
static void hll(const double*l,const double*r,double g,double*f){
  double cl=sqrt(g*l[2]/l[0]),cr=sqrt(g*r[2]/r[0]);
  double sl=fmin(l[1]-cl,r[1]-cr),sr=fmax(l[1]+cl,r[1]+cr);
  double El=l[2]/(g-1)+0.5*l[0]*l[1]*l[1],Er=r[2]/(g-1)+0.5*r[0]*r[1]*r[1];
  double Ul[3]={l[0],l[0]*l[1],El},Ur[3]={r[0],r[0]*r[1],Er};
  double Fl[3]={l[0]*l[1],l[0]*l[1]*l[1]+l[2],l[1]*(El+l[2])},Fr[3]={r[0]*r[1],r[0]*r[1]*r[1]+r[2],r[1]*(Er+r[2])};
  for(int k=0;k<3;k++)f[k]=sl>=0?Fl[k]:(sr<=0?Fr[k]:(sr*Fl[k]-sl*Fr[k]+sl*sr*(Ur[k]-Ul[k]))/(sr-sl));
  f[3]=f[0]*(f[0]>0?l[3]:r[3]);}
static double vl(double a,double b){return a*b<=0?0:2*a*b/(a+b);}
/* fl / fr_ must hold the boundary fluxes for this step */
static void pipe_step(Pipe*p,double dt){
  int n=p->n;double g=p->g,k=dt/p->dx;static double W[MAXC][4],L[MAXC][4],R[MAXC][4],F[MAXC+1][4];
  for(int i=0;i<n;i++)prim(p,i,W[i]);
  for(int i=0;i<n;i++){double s[4];for(int q=0;q<4;q++)s[q]=(i==0||i==n-1)?0:vl(W[i][q]-W[i-1][q],W[i+1][q]-W[i][q]);
    double r=W[i][0],u=W[i][1],P=W[i][2],h=0.5*k,d[4];
    d[0]=-h*(u*s[0]+r*s[1]);d[1]=-h*(u*s[1]+s[2]/r);d[2]=-h*(u*s[2]+g*P*s[1]);d[3]=-h*u*s[3];
    for(int q=0;q<4;q++){L[i][q]=W[i][q]+d[q]-0.5*s[q];R[i][q]=W[i][q]+d[q]+0.5*s[q];}
    if(L[i][0]<=0.01||R[i][0]<=0.01||L[i][2]<=500||R[i][2]<=500)for(int q=0;q<4;q++)L[i][q]=R[i][q]=W[i][q];}
  for(int i=1;i<n;i++)hll(R[i-1],L[i],g,F[i]);
  memcpy(F[0],p->fl,32);memcpy(F[n],p->fr_,32);
  double cp=g*RG/(g-1);
  for(int i=0;i<n;i++){p->r[i]+=k*(F[i][0]-F[i+1][0]);p->m[i]+=k*(F[i][1]-F[i+1][1]);p->E[i]+=k*(F[i][2]-F[i+1][2]);p->Y[i]+=k*(F[i][3]-F[i+1][3]);
    if(p->r[i]<0.02)p->r[i]=0.02;
    double u=p->m[i]/p->r[i],au=fabs(u),ke=0.5*p->r[i]*u*u;double T=(p->g-1)*fmax(p->E[i]-ke,1000)/p->r[i]/RG;
    p->m[i]/=1+dt*p->fr*0.5*au/p->D;                       /* wall friction, implicit; energy stays (becomes heat) */
    double hc=p->ht*p->fr/8*p->r[i]*(au+8)*cp;p->E[i]+=dt*4*hc/p->D*(p->Tw-T);}}

/* ---------- 0D volume ---------- */
typedef struct{double V,m,E,Y,g;double dm,dE,dY;}Vol;
static void vol_init(Vol*v,double V,double g,double T,double y,double p){v->V=V;v->g=g;v->m=p*V/RG/T;v->E=p*V/(g-1);v->Y=y*v->m;v->dm=v->dE=v->dY=0;}
static void vol_prim(const Vol*v,double*w){w[0]=v->m/v->V;w[1]=0;w[2]=(v->g-1)*v->E/v->V;w[3]=v->Y/v->m;}
static void vol_step(Vol*v,double dt){v->m+=dt*v->dm;v->E+=dt*v->dE;v->Y+=dt*v->dY;v->dm=v->dE=v->dY=0;v->m=fmax(v->m,1e-7);v->E=fmax(v->E,1);}
/* Characteristic boundary between a pipe end and a reservoir at rest (p0,T0,y0).
 * s=+1 for a right end, -1 for a left end. Velocities below are positive OUT of the pipe.
 * outgoing wave: p* + rho c v* = p + rho c v.  Outflow: p* = p0 (jet, no recovery).
 * Inflow: isentropic acceleration from reservoir stagnation state (+ entry loss Kin).
 * Do NOT use a plain HLL flux against a resting ghost cell here: it behaves like an absorbing end. */
static void resv(Pipe*p,int end,double p0,double T0,double y0,double*f){
  double w[4];prim(p,end?p->n-1:0,w);double g=p->g,sg=end?1:-1,v=sg*w[1],c=sqrt(g*w[2]/w[0]),Z=w[0]*c;
  double J=w[2]+Z*v,ps,vs,rs,ys;
  if(J>=p0){ps=p0;vs=(J-ps)/Z;rs=w[0]*pow(ps/w[2],1/g);double cs=sqrt(g*ps/rs);
    if(vs>cs){vs=cs;ps=fmax(p0,J-Z*vs);rs=w[0]*pow(ps/w[2],1/g);}ys=w[3];}
  else{double c02=g*RG*T0,Kin=1.3,V=0; /* V = inflow speed; solve p0*(1-(g-1)/2 K V^2/c0^2)^(g/(g-1)) = J + Z V */
    for(int it=0;it<8;it++){double q=fmax(0.05,1-(g-1)/2*Kin*V*V/c02),P=p0*pow(q,g/(g-1)),dP=-p0*g*Kin*V/c02*pow(q,1/(g-1));V=clampd(V-(P-J-Z*V)/(dP-Z),0,sqrt(c02*2/(g+1)));}
    double q=fmax(0.05,1-(g-1)/2*V*V/c02),qk=fmax(0.05,1-(g-1)/2*Kin*V*V/c02);ps=p0*pow(qk,g/(g-1));rs=ps/(RG*T0*q);vs=-V;ys=y0;}
  double u=sg*vs;f[0]=rs*u;f[1]=rs*u*u+ps;f[2]=u*(g/(g-1)*ps+0.5*rs*u*u);f[3]=f[0]*ys;}
static void couple(Pipe*p,int end,Vol*v){double b[4],*f=end?p->fr_:p->fl;vol_prim(v,b);resv(p,end,b[2],b[2]/b[0]/RG,b[3],f);
  double s=end?1:-1;v->dm+=s*f[0]*p->A;v->dE+=s*f[2]*p->A;v->dY+=s*f[3]*p->A;}
static double openend(Pipe*p,int end){double*f=end?p->fr_:p->fl;resv(p,end,PATM,TATM,0,f);return (end?1:-1)*f[0]*p->A;}
/* isentropic nozzle: mass flow from (p0,T0) to p1 through CdA */
static double nozzle(double CdA,double p0,double T0,double p1,double g){double pr=p1/p0,pc=pow(2/(g+1),g/(g-1));
  if(pr<pc)pr=pc;double t=pow(pr,2/g)-pow(pr,(g+1)/g);return t<=0?0:CdA*p0/sqrt(RG*T0)*sqrt(2*g/(g-1)*t);}
/* near-zero pressure drop is linearised to stop chatter */
static double flow(double CdA,double pa,double Ta,double pb,double Tb,double g){double d=pa-pb,s=1;double lim=150;if(fabs(d)<lim)s=fabs(d)/lim>0?sqrt(fabs(d)/lim):0;
  return d>=0?s*nozzle(CdA,pa,Ta,pb,g):-s*nozzle(CdA,pb,Tb,pa,g);}

typedef struct{const char*name;int ncyl,nbank;double B,S,rod,CR;double fire[MAXCYL];int bank[MAXCYL];
 int ni,ne;double Di,De,Li,Le,ivo,ivc,evo,evc;         /* ivo BTDC, ivc ABDC, evo BBDC, evc ATDC : seat-to-seat */
 double ivo2,ivc2,evo2,evc2,Li2,Le2,vtec;               /* optional low cam, used below vtec rpm */
 double Lin,Din,Lex,Dex,Lpipe,Dpipe,Ltail,Dtail,Vpl,Dthr,V1,V2;
 double boost,Tint,turbA;int diesel;double AFR,LHV,dur0,durN,ca50;double fm;}Cfg;
static Cfg presets[]={
{"i4_f20c",4,1,.087,.084,.153,11.0,{0,540,180,360},{0,0,0,0},2,2,.036,.031,.01265,.01166,25,58,55,22, 8,42,38,8,.0085,.0082,5800,
 .30,.045,.55,.042,2.4,.057,.5,.055,.004,.062,.004,.010, 0,300,0, 0,12.8,42.9e6,38,10,9,1.0},
{"v8_cross_ls3",8,2,.10325,.092,.1539,10.7,{0,270,630,540,450,360,180,90},{0,1,0,1,0,1,0,1},1,1,.055,.0404,.0140,.0133,22,62,70,20, 0,0,0,0,0,0,0,
 .26,.052,.45,.044,2.4,.063,.5,.06,.007,.090,.004,.010, 0,303,0, 0,12.8,42.9e6,44,10,9,1.0},
{"v8_flat_voodoo",8,2,.094,.093,.1507,12.0,{0,540,360,180,90,630,450,270},{0,0,0,0,1,1,1,1},2,2,.0383,.0323,.0140,.0140,24,62,62,24, 0,0,0,0,0,0,0,
 .24,.052,.50,.044,2.4,.063,.5,.06,.007,.087,.004,.010, 0,303,0, 0,12.8,42.9e6,40,10,9,1.0},
{"i6_turbo_2jz",6,1,.086,.086,.142,8.5,{0,480,240,600,120,360},{0,0,0,0,0,0},2,2,.0336,.029,.0083,.0084,4,48,45,5, 0,0,0,0,0,0,0,
 .30,.045,.18,.038,2.6,.070,.5,.07,.006,.075,.005,.012, 0.75,320,10.5e-4, 0,11.8,42.9e6,44,10,16,1.0},
{"i4_diesel",4,1,.081,.0955,.144,16.2,{0,540,180,360},{0,0,0,0},2,2,.0265,.0245,.0085,.0085,8,28,38,8, 0,0,0,0,0,0,0,
 .28,.034,.12,.032,2.8,.055,.4,.055,.003,.055,.004,.008, 1.20,325,4.6e-4, 1,18.5,42.7e6,55,12,-3,1.1},
};
/* tuned values for data makers do not publish; override the table above */
static void calibrate(Cfg*C){
  if(!strcmp(C->name,"i4_f20c")){C->Lin=0.245;C->Din=0.046;C->Lex=0.8;C->Dex=0.042;C->ivo=38;C->ivc=51;C->evo=68;C->evc=35;C->ivo2=3;C->ivc2=48;C->evo2=49;C->evc2=9;C->fm=0.75;C->Dpipe=0.063;}
  if(!strcmp(C->name,"v8_cross_ls3")){C->Lin=0.435;C->Din=0.056;C->Lex=0.31;C->Dex=0.041;C->ivo=23;C->ivc=60.5;C->evo=45;C->evc=25;C->fm=0.8;C->Dpipe=0.06;}
  if(!strcmp(C->name,"v8_flat_voodoo")){C->Lin=0.345;C->Din=0.055;C->Lex=0.665;C->Dex=0.0405;C->ivo=20.5;C->ivc=46.5;C->evo=55;C->evc=24;C->fm=0.75;C->Dpipe=0.0695;}
}
static double liftf(double x,double Lm){if(x<=0||x>=1)return 0;double s=sin(PI*x);return Lm*pow(s,1.5);}
static double wrap720(double a){a=fmod(a,720);return a<0?a+720:a;}
static double valveA(int n,double D,double L){double cur=PI*D*L*0.95,seat=PI/4*D*D*0.82;double Aeff=cur<seat?cur:seat;return n*Aeff*0.66;}
/* smooth the curtain->throat transition and use Cd 0.66 on geometric area */

int main(int c,char**v){int bk=getenv("ICE_BANK")?atoi(getenv("ICE_BANK")):-1; /* listen to one bank only */
  if(c<4){for(unsigned i=0;i<sizeof presets/sizeof*presets;i++)puts(presets[i].name);return 1;}
  Cfg*C=0;for(unsigned i=0;i<sizeof presets/sizeof*presets;i++)if(!strcmp(presets[i].name,v[1]))C=&presets[i];if(!C)return 1;
  calibrate(C);
  /* overrides for calibration: ICE_OVR="Lin=.3,ivc=60" ; ICE_FS, ICE_DX, ICE_CYC */
  {char*o=getenv("ICE_OVR");if(o){char b[512];strncpy(b,o,511);b[511]=0;for(char*t=strtok(b,",");t;t=strtok(0,",")){char*e=strchr(t,'=');if(!e)continue;*e=0;double x=atof(e+1);
#define O(k) if(!strcmp(t,#k))C->k=x;
  O(Lin)O(Din)O(Lex)O(Dex)O(ivo)O(ivc)O(evo)O(evc)O(fm)O(ca50)O(dur0)O(durN)O(boost)O(turbA)O(Dpipe)O(Dtail)O(Vpl)O(AFR)O(ivo2)O(ivc2)O(evo2)O(evc2)O(CR)}}}
  double rpm=atof(v[2]),thr=atof(v[3]);double fs=getenv("ICE_FS")?atof(getenv("ICE_FS")):96000,dt=1/fs;const char*wav=c>4?v[4]:0;double sec=c>5?atof(v[5]):3;
  int n=C->ncyl;double Ap=PI*C->B*C->B/4,Vd=Ap*C->S,Vc=Vd/(C->CR-1),a=C->S/2,l=C->rod;
  if(C->vtec>0&&rpm<C->vtec){C->ivo=C->ivo2;C->ivc=C->ivc2;C->evo=C->evo2;C->evc=C->evc2;C->Li=C->Li2;C->Le=C->Le2;}
  double w=rpm*2*PI/60,Sp=2*C->S*rpm/60,dth=rpm*6*dt;double dx=getenv("ICE_DX")?atof(getenv("ICE_DX")):.025;double cycw=getenv("ICE_CYC")?atof(getenv("ICE_CYC")):30;
  Pipe in[MAXCYL],ex[MAXCYL],mp[2],mid[2],tp[2];Vol pl,col[2],m1[2],m2[2],cat[2];
  double psrc=PATM*(1+C->boost);
  for(int i=0;i<n;i++){pipe_init(&in[i],C->Lin,C->Din,dx,1.4,330,310,0);pipe_init(&ex[i],C->Lex,C->Dex,dx,1.33,850,900,1);}
  vol_init(&pl,C->Vpl,1.4,C->Tint,0,C->boost>0?psrc:PATM);
  for(int b=0;b<C->nbank;b++){vol_init(&col[b],.0008,1.33,900,1,PATM);vol_init(&cat[b],.0015,1.33,850,1,PATM);pipe_init(&mp[b],C->Lpipe,C->Dpipe,dx,1.33,600,700,1);
    vol_init(&m1[b],C->V1,1.33,600,1,PATM);pipe_init(&mid[b],.25,C->Dpipe,dx,1.33,500,600,1);vol_init(&m2[b],C->V2,1.33,600,1,PATM);pipe_init(&tp[b],C->Ltail,C->Dtail,dx,1.33,450,600,1);}
  struct{double m,E,Y,T,V,p,mf,th,pr,Vr,Tr,pmax,xb,air,Wc,Wp;}cy[MAXCYL];double prevm=0;
  double iv=C->ivc,DurI=C->ivo+180+C->ivc,DurE=C->evo+180+C->evc;
  double dur=C->dur0+C->durN*rpm/1000*0.5;double th0=C->diesel?C->ca50:C->ca50-0.5176*dur; /* diesel: ca50 field holds start of combustion */
#define VOLF(t) (Vc+Ap*(a+l-(a*cos((t)*PI/180)+sqrt(l*l-a*a*sin((t)*PI/180)*sin((t)*PI/180)))))
  for(int i=0;i<n;i++){memset(&cy[i],0,sizeof cy[i]);cy[i].th=wrap720(-C->fire[i]);cy[i].V=VOLF(cy[i].th);cy[i].T=400;cy[i].p=PATM;cy[i].m=PATM*cy[i].V/RG/400;cy[i].E=cy[i].m*emix(400,0);cy[i].pr=PATM;cy[i].Vr=Vd+Vc;cy[i].Tr=330;}
  int warm=(int)(fmax(cycw,cycw>=30?rpm/60.*1.2:0)*720/dth),meas=(int)((cycw>=30?8:4)*720/dth);if(wav)meas=(int)(sec*fs);
  double Wn=0,Wpump=0,pmaxS=0,fuel=0,airS=0,HTs=0;int pmN=0,cyc=0;double mprev[3]={0,0,0};float*au=wav?malloc(sizeof(float)*(meas/2+2)):0;double lp1=0,lp2=0;double Tex=0,mex=0;double nz=0;unsigned rs=1;
  clock_t t0=clock();
  for(long s=0;s<warm+meas;s++){int M=s>=warm;
    /* source -> plenum */
    double wp[4];vol_prim(&pl,wp);double Tpl=wp[2]/wp[0]/RG;
    double Ath=PI/4*C->Dthr*C->Dthr*(0.004+0.996*thr)*0.85;if(C->diesel)Ath=PI/4*C->Dthr*C->Dthr*.85;
    double mt=flow(Ath,psrc,C->Tint,wp[2],Tpl,1.4);pl.dm+=mt;pl.dE+=mt*1004.5*(mt>0?C->Tint:Tpl);pl.dY+=mt>0?0:mt*wp[3];
    for(int i=0;i<n;i++){couple(&in[i],0,&pl);couple(&ex[i],1,&col[C->bank[i]]);}
    for(int i=0;i<n;i++){
      double th=cy[i].th;
      double xi=wrap720(th-(360-C->ivo))/DurI,xe=wrap720(th-(180-C->evo))/DurE;
      double Li=liftf(xi,C->Li),Le=liftf(xe,C->Le);double w1[4],w2[4];prim(&in[i],in[i].n-1,w1);prim(&ex[i],0,w2);
      double T1=w1[2]/w1[0]/RG,T2=w2[2]/w2[0]/RG;double p1=w1[2],p2=w2[2];
      double yc=clampd(cy[i].Y/cy[i].m,0,1);
      double p01=p1+(w1[1]>0?0.5*w1[0]*w1[1]*w1[1]:0),T01=T1+(w1[1]>0?w1[1]*w1[1]/2/1004.5:0);
      double fi=Li>0?flow(valveA(C->ni,C->Di,Li),p01,T01,cy[i].p,cy[i].T,1.37):0;       /* + into cyl */
      double fe=Le>0?flow(valveA(C->ne,C->De,Le),cy[i].p,cy[i].T,p2,T2,1.32):0;          /* + out of cyl */
      double hi,yi,he,ye;
      if(fi>0){hi=emix(T01,w1[3])+RG*T01;yi=w1[3];}else{hi=emix(cy[i].T,yc)+RG*cy[i].T;yi=yc;}
      if(fe>0){he=emix(cy[i].T,yc)+RG*cy[i].T;ye=yc;}else{he=emix(T2,w2[3])+RG*T2;ye=w2[3];}
      /* pipe-side boundary fluxes (enthalpy with the pipe's constant cp) */
      double Ti=fi>0?T01:cy[i].T,cpi=1.4*RG/.4;double jf=fi/in[i].A;double ui=jf/w1[0];in[i].fr_[0]=jf;in[i].fr_[1]=fmax(2000,p1-sqrt(1.4*p1*w1[0])*(ui-w1[1]))+jf*ui;in[i].fr_[2]=jf*cpi*Ti;in[i].fr_[3]=jf*yi;
      double Te=fe>0?cy[i].T:T2,cpe=1.33*RG/.33;jf=fe/ex[i].A;double ue=jf/w2[0];ex[i].fl[0]=jf;ex[i].fl[1]=fmax(2000,p2+sqrt(1.33*p2*w2[0])*(ue-w2[1]))+jf*ue;ex[i].fl[2]=jf*cpe*Te;ex[i].fl[3]=jf*ye;
      /* combustion */
      double thc=th>360?th-720:th;double dQ=0;
      if(th<=180+iv&&th+dth>180+iv){}
      double ivcA=540+iv;if(cy[i].th<ivcA&&cy[i].th+dth>=ivcA){cy[i].pr=cy[i].p;cy[i].Vr=cy[i].V;cy[i].Tr=cy[i].T;
        double air=cy[i].m-cy[i].Y;double load=C->diesel?clampd(thr,.05,1):1;cy[i].mf=air/C->AFR*load;cy[i].air=air;cy[i].xb=0;
        if(M){fuel+=cy[i].mf;airS+=air;cyc++;}}
      if(thc>=th0-1&&thc<th0+2.2*dur&&cy[i].mf>0){double z=(thc+dth-th0)/dur,xb;
        if(z<=0)xb=0;else if(C->diesel){double z1=z/0.22;xb=0.08*(1-exp(-5*pow(z1,2.5)))+0.92*(1-exp(-4.5*pow(z,1.7)));}else xb=1-exp(-5*z*z*z);
        double lam=C->AFR/14.6;double ec=C->diesel?0.985:0.965*fmin(1,lam/0.98)*(1-0.0*lam);
        double d=xb-cy[i].xb;cy[i].xb=xb;dQ=d*cy[i].mf*C->LHV*ec;double my=C->diesel?d*cy[i].mf*14.6:d*cy[i].air;cy[i].Y=fmin(cy[i].m,cy[i].Y+my);if(cy[i].xb<1.0)cy[i].m+=d*cy[i].mf;}
      /* Woschni */
      int closed=!(Li>0||Le>0);double C1=closed?2.28:6.18,C2=thc>th0&&thc<140?3.24e-3:0;double pm=cy[i].pr*pow(cy[i].Vr/cy[i].V,1.33);
      double wg=C1*Sp+C2*Vd*cy[i].Tr/(cy[i].pr*cy[i].Vr)*fmax(0,cy[i].p-pm);double h=3.26*pow(C->B,-.2)*pow(cy[i].p/1000,.8)*pow(cy[i].T,-.55)*pow(fmax(wg,.1),.8);
      double As=2*Ap*1.1+PI*C->B*(cy[i].V-Vc)/Ap;double Tw=C->diesel?480:450;double q=h*As*(cy[i].T-Tw);
      double thn=th+dth,Vn=VOLF(thn),dV=Vn-cy[i].V;double pmid=cy[i].p*(1-0.5*1.35*dV/cy[i].V)+0.5*dQ*0.33/cy[i].V;double dW=pmid*dV;
      cy[i].m+=dt*(fi-fe);cy[i].Y+=dt*(fi*yi-fe*ye);cy[i].E+=dt*(fi*hi-fe*he-q)+dQ-dW;
      if(cy[i].m<1e-7)cy[i].m=1e-7;cy[i].Y=clampd(cy[i].Y,0,cy[i].m);double y=cy[i].Y/cy[i].m;
      cy[i].T=Tfrom(cy[i].E/cy[i].m,y,cy[i].T);if(cy[i].T<=201||cy[i].T>=3499)cy[i].E=cy[i].m*emix(cy[i].T,y);cy[i].V=Vn;cy[i].p=cy[i].m*RG*cy[i].T/Vn;
      if(cy[i].p>cy[i].pmax)cy[i].pmax=cy[i].p;
      if(M){double Wg=dW-PATM*0*dV;Wn+=Wg;if(th>180&&th<540)Wpump+=Wg;HTs+=q*dt;if(fe>0){Tex+=fe*cy[i].T;mex+=fe;}}
      if(thn>=720){thn-=720;}
      if(th<180&&thn>=180){if(M){pmaxS+=cy[i].pmax;pmN++;}cy[i].pmax=0;}
      cy[i].th=thn;}
    double mo=0;double jet=0;
    for(int b=0;b<C->nbank;b++){
      if(C->turbA>0){double w1[4],w2[4];vol_prim(&col[b],w1);vol_prim(&cat[b],w2);double T1=w1[2]/w1[0]/RG,T2=w2[2]/w2[0]/RG;double f=flow(C->turbA,w1[2],T1,w2[2],T2,1.33);double T=(f>0?T1*0.93:T2),y=f>0?w1[3]:w2[3],cp=1.33*RG/.33;
        col[b].dm-=f;col[b].dE-=f*cp*T;col[b].dY-=f*y;cat[b].dm+=f;cat[b].dE+=f*cp*T;cat[b].dY+=f*y;couple(&mp[b],0,&cat[b]);}
      else couple(&mp[b],0,&col[b]);
      couple(&mp[b],1,&m1[b]);couple(&mid[b],0,&m1[b]);couple(&mid[b],1,&m2[b]);couple(&tp[b],0,&m2[b]);
      double o=openend(&tp[b],1);if(bk<0||bk==b)mo+=o;double wt[4];prim(&tp[b],tp[b].n-1,wt);jet+=wt[0]*wt[1]*wt[1]*tp[b].A;}
    for(int i=0;i<n;i++){pipe_step(&in[i],dt);pipe_step(&ex[i],dt);}
    vol_step(&pl,dt);for(int b=0;b<C->nbank;b++){vol_step(&col[b],dt);if(C->turbA>0)vol_step(&cat[b],dt);vol_step(&m1[b],dt);vol_step(&m2[b],dt);pipe_step(&mp[b],dt);pipe_step(&mid[b],dt);pipe_step(&tp[b],dt);}
    /* far field at 1 m: monopole p = 2/(4 pi r) d(mdot)/dt (rigid ground) + jet noise */
    double pe=2*(mo-mprev[0])*fs/(4*PI);double pin=2*(mt-mprev[1])*fs/(4*PI);mprev[0]=mo;mprev[1]=mt;
    rs=rs*1664525u+1013904223u;double wn=(double)(int)rs/2147483648.0;nz+=0.25*(wn-nz);
    double sig=pe-0.3*pin+0.25*nz*jet;lp1+=0.6*(sig-lp1);lp2+=0.6*(lp1-lp2);
    if(M&&wav&&(s-warm)%2==0)au[(s-warm)/2]=lp2;
  }
  double el=(double)(clock()-t0)/CLOCKS_PER_SEC,simt=(warm+meas)*dt;
  double cycles=meas*dth/720;double Vt=Vd*n;double imep=Wn/cycles/Vt/1e5,pmep=Wpump/cycles/Vt/1e5;double pm=pmaxS/(pmN?pmN:1)/1e5;
  double fmep=C->fm*(0.4+0.005*pm+0.09*Sp+0.0009*Sp*Sp);double bmep=imep-fmep;double Tq=bmep*1e5*Vt/(4*PI);double P=Tq*w;
  double ve=airS/cycles/(PATM/RG/TATM*Vt),mfr=fuel/(meas*dt),bsfc=P>0?mfr*3.6e6/(P/1000)*1000/1000:0;
  printf("%-15s rpm %5.0f thr %.2f | T %6.1f Nm P %6.1f kW | VE %.3f IMEPn %5.2f PMEP %5.2f FMEP %4.2f BMEP %5.2f bar | pmax %5.1f bar EVflowT %4.0f K | BSFC %4.0f g/kWh BTE %4.1f%% | heatloss %4.1f%% | rt x%.2f\n",
   C->name,rpm,thr,Tq,P/1000,ve,imep,pmep,fmep,bmep,pm,Tex/mex,bsfc,P>0?100*P/(mfr*C->LHV):0,100*HTs/(fuel*C->LHV),simt/el);
  if(wav){int N=meas/2;double mx=0,rms=0;for(int i=0;i<N;i++){mx=fmax(mx,fabs(au[i]));rms+=au[i]*au[i];}rms=sqrt(rms/N);printf("  1 m level: %.1f dB SPL rms, peak %.1f Pa\n",20*log10(rms/2e-5),mx);
    FILE*f=fopen(wav,"wb");int sr=48000,ds=N*2,x;short sh;fwrite("RIFF",1,4,f);x=36+ds;fwrite(&x,4,1,f);fwrite("WAVEfmt ",1,8,f);x=16;fwrite(&x,4,1,f);sh=1;fwrite(&sh,2,1,f);fwrite(&sh,2,1,f);fwrite(&sr,4,1,f);x=sr*2;fwrite(&x,4,1,f);sh=2;fwrite(&sh,2,1,f);sh=16;fwrite(&sh,2,1,f);fwrite("data",1,4,f);fwrite(&ds,4,1,f);
    for(int i=0;i<N;i++){sh=(short)(au[i]/mx*29000);fwrite(&sh,2,1,f);}fclose(f);}
  return 0;}
